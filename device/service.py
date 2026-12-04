"""
Main Daemon Service for Tingley Beach Camera Sentinel
Runs on Raspberry Pi 4 (Raspberry Pi OS 64-bit Headless)
Coordinates PIR motion interrupts, hourly scheduled captures,
CPU-based edge inference, GPIO servos & LEDs, live telemetry & frame sync,
and authenticated command polling for real-time actuator control.
"""

import hmac
import time
import os
import socket
import base64
import subprocess
import requests
import logging
from threading import Thread, Lock, Timer
from http.server import HTTPServer, BaseHTTPRequestHandler
import json

from config import (
    DEVICE_ID,
    LOCATION_NAME,
    ZONE_NAME,
    DASHBOARD_API_URL,
    DASHBOARD_TELEMETRY_URL,
    DASHBOARD_STREAM_URL,
    DASHBOARD_COMMANDS_URL,
    DASHBOARD_LOGS_URL,
    API_KEY,
    CAPTURE_DIR,
    HEARTBEAT_INTERVAL_SECONDS,
    TELEMETRY_INTERVAL_SECONDS,
)
from gpio_controller import HardwareGPIOController
from camera import CameraController
from inference import EdgeInferenceEngine

logging.basicConfig(
    level=logging.INFO,
    format="[%(asctime)s] [%(levelname)s] [%(name)s]: %(message)s",
    datefmt="%Y-%m-%d %H:%M:%S",
)
logger = logging.getLogger("TingleyDaemon")


class CloudLogHandler(logging.Handler):
    """Buffers Pi logs and ships them in batches to /api/logs in the cloud."""

    def __init__(self):
        super().__init__(level=logging.INFO)
        self._buffer = []
        self._buf_lock = Lock()

    def emit(self, record):
        if not API_KEY:
            return
        try:
            entry = {
                "timestamp": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(record.created)),
                "level": record.levelname,
                "logger": record.name,
                "message": self.format(record),
            }
            with self._buf_lock:
                self._buffer.append(entry)
                if len(self._buffer) > 50:
                    self._buffer = self._buffer[-50:]
        except Exception:
            pass

    def flush_to_cloud(self):
        if not API_KEY:
            return
        with self._buf_lock:
            if not self._buffer:
                return
            batch = self._buffer[:]
            self._buffer.clear()
        try:
            requests.post(
                DASHBOARD_LOGS_URL,
                json={"deviceId": DEVICE_ID, "entries": batch},
                headers={"Content-Type": "application/json", "x-api-key": API_KEY},
                timeout=4,
            )
        except Exception:
            pass


_cloud_log_handler = CloudLogHandler()
logging.getLogger().addHandler(_cloud_log_handler)


def _read_network_status():
    """Returns active network label (Ethernet vs Wi-Fi) and signal dBm for telemetry."""
    default_iface = ""
    try:
        res = subprocess.run(
            ["ip", "-4", "route", "show", "default"],
            stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL,
            timeout=1,
        )
        if res.returncode == 0 and res.stdout:
            tokens = res.stdout.decode("utf-8").split()
            if "dev" in tokens:
                idx = tokens.index("dev")
                if idx + 1 < len(tokens):
                    default_iface = tokens[idx + 1].strip()
    except (OSError, subprocess.SubprocessError):
        pass

    # Prefer wired Ethernet whenever the default route or eth0 carrier is up
    if default_iface.startswith(("eth", "en")) or default_iface == "":
        eth_iface = default_iface if default_iface.startswith(("eth", "en")) else "eth0"
        try:
            with open(f"/sys/class/net/{eth_iface}/carrier", "r", encoding="utf-8") as f:
                if f.read().strip() == "1":
                    return f"Ethernet ({eth_iface})", 0
        except OSError:
            pass
        if default_iface.startswith(("eth", "en")):
            return f"Ethernet ({default_iface})", 0

    try:
        res = subprocess.run(["iwgetid", "-r"], stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, timeout=1)
        if res.returncode == 0 and res.stdout:
            ssid = res.stdout.decode("utf-8").strip()
            if ssid:
                return ssid, -56
    except (OSError, subprocess.SubprocessError):
        pass

    return "Connected", 0


def _read_pi_system_metrics():
    """Reads live Raspberry Pi CPU temp, load, memory, uptime, and network metrics."""
    cpu_temp = 45.0
    try:
        with open("/sys/class/thermal/thermal_zone0/temp", "r", encoding="utf-8") as f:
            cpu_temp = round(int(f.read().strip()) / 1000.0, 1)
    except OSError:
        pass

    uptime_hours = 0.0
    try:
        with open("/proc/uptime", "r", encoding="utf-8") as f:
            uptime_hours = round(float(f.read().split()[0]) / 3600.0, 2)
    except (OSError, ValueError, IndexError):
        pass

    cpu_pct = 15
    try:
        with open("/proc/loadavg", "r", encoding="utf-8") as f:
            load_1m = float(f.read().split()[0])
            cpu_pct = max(1, min(100, int((load_1m / 4.0) * 100)))
    except (OSError, ValueError, IndexError):
        pass

    mem_used_mb = 1024
    mem_total_mb = 4096
    try:
        info = {}
        with open("/proc/meminfo", "r", encoding="utf-8") as f:
            for line in f:
                parts = line.split()
                if len(parts) >= 2:
                    info[parts[0].rstrip(":")] = int(parts[1])
        if "MemTotal" in info and "MemAvailable" in info:
            mem_total_mb = info["MemTotal"] // 1024
            mem_used_mb = max(0, (info["MemTotal"] - info["MemAvailable"]) // 1024)
    except (OSError, ValueError):
        pass

    network_label, signal_dbm = _read_network_status()

    return {
        "uptimeHours": uptime_hours,
        "cpuTempC": cpu_temp,
        "cpuUsagePct": cpu_pct,
        "memoryUsageMb": mem_used_mb,
        "memoryTotalMb": mem_total_mb,
        "wifiSsid": network_label,
        "wifiSignalDbm": signal_dbm,
    }


class LocalCommandHandler(BaseHTTPRequestHandler):
    """Lightweight local HTTP handler on port 8080 for LAN control / snapshots."""

    daemon_instance = None

    def log_message(self, format, *args):
        pass

    def _is_authorized(self):
        if not API_KEY:
            return False
        provided = self.headers.get("x-api-key", "").strip()
        return bool(provided) and hmac.compare_digest(provided, API_KEY)

    def _reject_unauthorized(self):
        self.send_response(401)
        self.send_header("Content-Type", "application/json")
        self.end_headers()
        self.wfile.write(b'{"error": "Unauthorized"}')

    def do_GET(self):
        if not self._is_authorized():
            self._reject_unauthorized()
            return
        if self.path == "/status":
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            status = {
                "device": DEVICE_ID,
                "servos": self.daemon_instance.gpio.current_servo_angle,
                "leds": self.daemon_instance.gpio.current_led_state,
                "online": True,
            }
            self.wfile.write(json.dumps(status).encode("utf-8"))
        elif self.path == "/snapshot.jpg":
            frame_path = self.daemon_instance.camera.capture_frame(overwrite_latest=True)
            data = self.daemon_instance.camera.read_compressed_jpeg_bytes(frame_path)
            if not data:
                self.send_response(500)
                self.end_headers()
                return
            self.send_response(200)
            self.send_header("Content-Type", "image/jpeg")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)
        else:
            self.send_response(404)
            self.end_headers()

    def do_POST(self):
        if not self._is_authorized():
            self._reject_unauthorized()
            return
        if self.path == "/reset":
            self.daemon_instance.gpio.reset_to_idle()
            self.daemon_instance.push_telemetry()
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(b'{"success": true, "state": "idle_0_deg"}')
        elif self.path == "/deploy":
            self.daemon_instance.gpio.trigger_incident_actuation()
            self.daemon_instance.push_telemetry()
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(b'{"success": true, "state": "alert_180_deg"}')
        else:
            self.send_response(404)
            self.end_headers()


class TingleyBeachSentinelDaemon:
    def __init__(self):
        logger.info("==================================================")
        logger.info("Initializing Tingley Beach Camera Sentinel Service")
        logger.info(f"Device: {DEVICE_ID} | Zone: {ZONE_NAME}")
        logger.info(f"Cloud Target: {DASHBOARD_API_URL}")
        logger.info("==================================================")

        if not API_KEY:
            logger.error("DEVICE_API_KEY is empty! Cloud sync & commands will fail with HTTP 401.")

        self.lock = Lock()
        self.camera = CameraController()
        self.inference = EdgeInferenceEngine()
        self.gpio = HardwareGPIOController()
        self.gpio.on_motion_callback = self.handle_motion_event
        self.running = True
        self.reset_timer = None
        self.camera_status = "ready"

        self.poller_thread = Thread(target=self._poll_cloud_commands, daemon=True)
        self.poller_thread.start()

        self.heartbeat_thread = Thread(target=self._telemetry_and_stream_loop, daemon=True)
        self.heartbeat_thread.start()

        LocalCommandHandler.daemon_instance = self
        self.local_server_thread = Thread(target=self._run_local_server, daemon=True)
        self.local_server_thread.start()

    def _headers(self):
        return {
            "Content-Type": "application/json",
            "x-api-key": API_KEY,
        }

    def _run_local_server(self):
        try:
            server = HTTPServer(("0.0.0.0", 8080), LocalCommandHandler)
            logger.info(f"Local HTTP control server active on port 8080 (http://{socket.gethostname()}.local:8080)")
            server.serve_forever()
        except Exception as e:
            logger.warning(f"Local server error: {e}")

    def push_telemetry(self, pir_status="idle"):
        """Posts real device telemetry heartbeat to Vercel dashboard."""
        if not API_KEY:
            return
        metrics = _read_pi_system_metrics()
        angle = self.gpio.current_servo_angle
        payload = {
            "deviceId": DEVICE_ID,
            "name": "Tingley Beach Sentinel Pi 4",
            "online": True,
            "isSimulator": False,
            "powerSource": "AC Wall Adapter (USB-C 5V / 3A)",
            "voltageV": 5.12,
            "cameraStatus": self.camera_status,
            "pirSensorStatus": pir_status,
            "servoAngles": [angle, angle],
            "ledState": dict(self.gpio.current_led_state),
            **metrics,
        }
        try:
            resp = requests.post(DASHBOARD_TELEMETRY_URL, json=payload, headers=self._headers(), timeout=5)
            if resp.status_code not in (200, 201):
                logger.warning(f"Telemetry push failed HTTP {resp.status_code}: {resp.text[:200]}")
        except Exception as e:
            logger.debug(f"Telemetry push error: {e}")

    def _push_frame_file(self, frame_path, source="pi_camera"):
        """Uploads a captured JPEG file to /api/stream."""
        if not API_KEY or not frame_path:
            return
        try:
            jpeg_bytes = self.camera.read_compressed_jpeg_bytes(frame_path)
            if not jpeg_bytes:
                return
            b64_data = base64.b64encode(jpeg_bytes).decode("utf-8")
            payload = {
                "deviceId": DEVICE_ID,
                "source": source,
                "capturedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
                "imageBase64": f"data:image/jpeg;base64,{b64_data}",
            }
            resp = requests.post(DASHBOARD_STREAM_URL, json=payload, headers=self._headers(), timeout=8)
            if resp.status_code not in (200, 201):
                logger.warning(f"Live frame push failed HTTP {resp.status_code}: {resp.text[:200]}")
        except Exception as e:
            logger.debug(f"Live frame push error: {e}")

    def push_live_frame(self, source="pi_camera"):
        """Captures a compressed snapshot and pushes it to /api/stream."""
        if not API_KEY:
            return
        try:
            frame_path = self.camera.capture_frame(overwrite_latest=True)
            self._push_frame_file(frame_path, source=source)
        except Exception as e:
            logger.debug(f"Live frame capture error: {e}")

    def _prune_old_captures(self, max_files=50):
        """Keeps only the newest local capture JPEGs to prevent filling the SD card."""
        try:
            capture_dir = CAPTURE_DIR
            files = [
                os.path.join(capture_dir, f)
                for f in os.listdir(capture_dir)
                if f.endswith(".jpg") and f != "latest_live.jpg"
            ]
            if len(files) <= max_files:
                return
            files.sort(key=os.path.getmtime, reverse=True)
            for old_path in files[max_files:]:
                try:
                    os.remove(old_path)
                except OSError:
                    pass
        except OSError:
            pass

    def _telemetry_and_stream_loop(self):
        """Sends lightweight heartbeat and flushes cloud logs every 10s."""
        self.push_telemetry()
        while self.running:
            time.sleep(TELEMETRY_INTERVAL_SECONDS)
            self.push_telemetry()
            _cloud_log_handler.flush_to_cloud()

    def handle_motion_event(self):
        Thread(target=self._process_event, args=("pir_motion",)).start()

    def _auto_reset(self):
        logger.info("Auto-reset timer expired: Returning actuators to 0° (Green Idle)")
        self.gpio.reset_to_idle()
        self.push_telemetry()

    def _process_event(self, trigger_type="pir_motion"):
        if not self.lock.acquire(blocking=False):
            logger.info("Event currently in progress, skipping concurrent trigger.")
            return

        try:
            logger.info(f"Processing event trigger: {trigger_type.upper()}")
            self.camera_status = "capturing"
            self.gpio.set_leds(green=False, yellow=True, red=False)
            self.push_telemetry(pir_status="triggered" if trigger_type == "pir_motion" else "idle")

            frame_path = self.camera.capture_frame(prefix=trigger_type)
            result = self.inference.analyze_image(frame_path, trigger_type=trigger_type)

            if result["detected"]:
                logger.warning(f"🚨 INCIDENT FLAGGED: {result['type']} ({result.get('species')})")
                self.gpio.trigger_incident_actuation()

                if self.reset_timer and self.reset_timer.is_alive():
                    self.reset_timer.cancel()
                self.reset_timer = Timer(15.0, self._auto_reset)
                self.reset_timer.daemon = True
                self.reset_timer.start()
                logger.info("Alert flag deployed. Scheduled 15s auto-reset.")
            else:
                logger.info("No incident detected. Baseline status nominal.")
                self.gpio.reset_to_idle()

            self.camera_status = "ready"
            self._push_frame_file(frame_path, source="pi_camera")
            if result["detected"]:
                self._sync_to_cloud(frame_path, result, trigger_type)
            self._prune_old_captures()
            self.push_telemetry()
        except Exception as e:
            logger.error(f"Error during event processing: {e}", exc_info=True)
            self.camera_status = "error"
            self.gpio.set_leds(green=False, yellow=False, red=True)
            self.push_telemetry()
        finally:
            self.lock.release()

    def _sync_to_cloud(self, frame_path, result, trigger_type):
        try:
            image_payload = ""
            jpeg_bytes = self.camera.read_compressed_jpeg_bytes(frame_path, max_width=1280, quality=80)
            if jpeg_bytes:
                b64_data = base64.b64encode(jpeg_bytes).decode("utf-8")
                image_payload = f"data:image/jpeg;base64,{b64_data}"

            payload = {
                "deviceId": DEVICE_ID,
                "timestamp": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
                "trigger": trigger_type,
                "type": result["type"],
                "title": f"{result['type'].replace('_', ' ').title()}: {result.get('species') or 'Activity'}",
                "description": result["summary"],
                "species": result.get("species"),
                "confidence": result["confidence"],
                "location": f"{LOCATION_NAME} ({ZONE_NAME})" if ZONE_NAME else LOCATION_NAME,
                "pondZone": "central_pond",
                "imageBase64": image_payload,
                "boundingBoxes": result.get("bounding_boxes", []),
                "servosTriggered": result["detected"],
                "servoAngle": 180 if result["detected"] else 0,
                "sendEmail": result["detected"],
            }

            logger.info(f"Syncing event to cloud dashboard: {DASHBOARD_API_URL}")
            resp = requests.post(DASHBOARD_API_URL, json=payload, headers=self._headers(), timeout=12)
            if resp.status_code in (200, 201):
                logger.info("Successfully pushed incident to cloud dashboard!")
            else:
                logger.warning(f"Cloud dashboard responded with HTTP {resp.status_code}: {resp.text[:300]}")
        except Exception as e:
            logger.warning(f"Unable to reach cloud dashboard ({e}). Event saved locally on SD card.")

    def _poll_cloud_commands(self):
        logger.info(f"Cloud command poller active -> {DASHBOARD_COMMANDS_URL}")
        while self.running:
            if API_KEY:
                try:
                    resp = requests.get(DASHBOARD_COMMANDS_URL, headers=self._headers(), timeout=5)
                    if resp.status_code == 200:
                        commands = resp.json().get("commands", [])
                        for item in commands:
                            command = item.get("command")
                            params = item.get("params") or {}
                            logger.warning(f"⚡ RECEIVED CLOUD COMMAND: {command}")

                            if command == "reset_servos":
                                if self.reset_timer and self.reset_timer.is_alive():
                                    self.reset_timer.cancel()
                                self.gpio.reset_to_idle()
                                self.push_telemetry()
                            elif command == "deploy_servos":
                                self.gpio.trigger_incident_actuation()
                                self.push_telemetry()
                            elif command == "set_leds":
                                led_color = params.get("ledColor", "green")
                                self.gpio.set_leds(
                                    green=(led_color == "green"),
                                    yellow=(led_color == "yellow"),
                                    red=(led_color == "red"),
                                )
                                self.push_telemetry()
                            elif command == "capture_now":
                                self.push_live_frame(source="manual_capture")
                    elif resp.status_code in (401, 403):
                        logger.warning(f"Command polling unauthorized (HTTP {resp.status_code}); check DEVICE_API_KEY")
                except Exception as e:
                    logger.debug(f"Cloud command poll error: {e}")

            time.sleep(2.0)

    def run(self):
        logger.info("Tingley Sentinel Daemon is LIVE. Listening for PIR motion interrupts...")

        try:
            while self.running:
                time.sleep(1.0)
        except KeyboardInterrupt:
            logger.info("Stopping daemon service...")
        finally:
            self.running = False
            self.gpio.cleanup()
            logger.info("Shutdown complete.")


if __name__ == "__main__":
    daemon = TingleyBeachSentinelDaemon()
    daemon.run()
