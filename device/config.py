import os


def _load_env_file(path):
    """Best-effort loader for KEY=VALUE .env files without overriding existing env."""
    if not os.path.isfile(path):
        return
    try:
        with open(path, "r", encoding="utf-8") as f:
            for line in f:
                line = line.strip()
                if not line or line.startswith("#") or "=" not in line:
                    continue
                k, v = line.split("=", 1)
                k = k.strip()
                v = v.strip().strip('"').strip("'")
                if k and k not in os.environ:
                    os.environ[k] = v
    except OSError:
        pass


_load_env_file("/opt/tingley/.env")
_load_env_file(os.path.join(os.path.dirname(__file__), ".env"))

# Device & Location
DEVICE_ID = os.getenv("DEVICE_ID", "tingley-pi4-01")
LOCATION_NAME = os.getenv("LOCATION_NAME", "Tingley Beach").strip()
ZONE_NAME = os.getenv("ZONE_NAME", "").strip()

# Cloud Dashboard API
DEFAULT_DASHBOARD_URL = "https://tingly-beach-camera-nj21.vercel.app"
DASHBOARD_API_URL = os.getenv(
    "DASHBOARD_API_URL", f"{DEFAULT_DASHBOARD_URL}/api/alerts"
).strip()
DASHBOARD_BASE_URL = (
    DASHBOARD_API_URL[: -len("/api/alerts")]
    if DASHBOARD_API_URL.endswith("/api/alerts")
    else DASHBOARD_API_URL.rstrip("/")
)
DASHBOARD_TELEMETRY_URL = f"{DASHBOARD_BASE_URL}/api/telemetry"
DASHBOARD_STREAM_URL = f"{DASHBOARD_BASE_URL}/api/stream"
DASHBOARD_COMMANDS_URL = f"{DASHBOARD_BASE_URL}/api/commands"
DASHBOARD_LOGS_URL = f"{DASHBOARD_BASE_URL}/api/logs"

API_KEY = os.getenv("DEVICE_API_KEY", "").strip()
HEARTBEAT_INTERVAL_SECONDS = 3600  # 1 hour baseline capture
TELEMETRY_INTERVAL_SECONDS = 10    # Live telemetry & frame heartbeat interval

# Hardware Pin Assignments (BCM numbering)
# Breadboard connected to Pi 4 via GPIO breakout ribbon
PIN_PIR_MOTION = 17         # PIR Motion Sensor digital out (Fresnel dome)

# Traffic Light LED Modules (2x modules with Red, Yellow, Green)
PIN_LED1_GREEN = 22
PIN_LED1_YELLOW = 27
PIN_LED1_RED = 18

PIN_LED2_GREEN = 23
PIN_LED2_YELLOW = 24
PIN_LED2_RED = 25

# Micro Servos (SG90) - Hardware/Software PWM
PIN_SERVO_1 = 12            # Hardware PWM0 (GPIO 12)
PIN_SERVO_2 = 13            # Hardware PWM1 (GPIO 13)
SERVO_ALERT_ANGLE = 180     # Target rotation on confirmed incident
SERVO_RESET_ANGLE = 0       # Rest position

# Camera Configuration
CAMERA_RESOLUTION = (1920, 1080)
CAMERA_ROTATION = 0
CAPTURE_DIR = "/opt/tingley/captures"

# Edge Inference Settings
CONFIDENCE_THRESHOLD = 0.50
MODEL_PATH = "/opt/tingley/models/yolov8n_wildlife_fishing.onnx"

# Notification / Detection Categories
TARGET_CLASSES = {
    "dead_animal": ["dead_duck", "dead_goose", "dead_fish", "dead_bird", "dead_animal"],
    "illegal_fishing": ["fishing_rod", "fishing_net", "angler_restricted_zone"],
}
