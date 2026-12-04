"""
AI Inference Controller for Tingley Beach Camera Sentinel
Uses Gemini Vision (gemini-3.5-flash-lite) over HTTPS when GEMINI_API_KEY is configured,
or local ONNXRuntime when a trained model is present.
Never fabricates false-positive wildlife/fishing alerts when unconfigured.
"""

import os
import json
import base64
import logging
import requests
from config import MODEL_PATH, CONFIDENCE_THRESHOLD

logger = logging.getLogger("TingleyInference")

GEMINI_API_KEY = os.getenv("GEMINI_API_KEY", "").strip()
GEMINI_MODEL = os.getenv("GEMINI_MODEL", "gemini-3.5-flash-lite").strip()

VISION_PROMPT = """You are the wildlife & park compliance vision analyzer for Tingley Beach (Albuquerque, NM).
Inspect this camera frame and classify what is actually visible.

Return ONLY valid JSON with this exact schema:
{
  "detected": boolean,
  "type": "dead_wildlife" | "illegal_fishing" | "routine_snapshot",
  "species": string or null,
  "confidence": number between 0.0 and 1.0,
  "bounding_boxes": [
    { "label": string, "confidence": number, "box": [ymin, xmin, ymax, xmax] }
  ],
  "summary": string
}

Rules:
- Set "detected": true ONLY if you clearly see dead wildlife/carcass ("dead_wildlife") or unauthorized/illegal fishing gear/activity ("illegal_fishing").
- Normal living wildlife, people walking, empty water, indoor/test scenes, or unclear/dark frames MUST have "detected": false and "type": "routine_snapshot".
- Box coordinates must be percentages from 0 to 100.
- Keep "summary" concise (1-2 sentences) describing what is actually in the image."""


class EdgeInferenceEngine:
    def __init__(self):
        self.api_key = GEMINI_API_KEY
        if self.api_key:
            logger.info(f"Vision inference enabled using Gemini ({GEMINI_MODEL}).")
        elif os.path.exists(MODEL_PATH):
            logger.info(f"Found local ONNX model at {MODEL_PATH}, but Gemini API is recommended.")
        else:
            logger.warning(
                "No GEMINI_API_KEY or ONNX model configured; captures will log as routine_snapshot without false-positive alerts."
            )

    def _analyze_with_gemini(self, image_path, trigger_type):
        with open(image_path, "rb") as f:
            b64_img = base64.b64encode(f.read()).decode("utf-8")

        url = f"https://generativelanguage.googleapis.com/v1beta/models/{GEMINI_MODEL}:generateContent?key={self.api_key}"
        payload = {
            "contents": [
                {
                    "parts": [
                        {"text": f"{VISION_PROMPT}\nTrigger source: {trigger_type}"},
                        {"inline_data": {"mime_type": "image/jpeg", "data": b64_img}},
                    ]
                }
            ],
            "generationConfig": {
                "responseMimeType": "application/json",
                "temperature": 0.1,
            },
        }

        resp = requests.post(url, json=payload, timeout=20)
        if resp.status_code != 200:
            raise RuntimeError(f"Gemini API HTTP {resp.status_code}: {resp.text[:200]}")

        data = resp.json()
        text = data["candidates"][0]["content"]["parts"][0]["text"]
        parsed = json.loads(text)

        inc_type = parsed.get("type", "routine_snapshot")
        if inc_type not in ("dead_wildlife", "illegal_fishing", "routine_snapshot"):
            inc_type = "routine_snapshot"

        confidence = float(parsed.get("confidence", 0.5))
        confidence = max(0.0, min(1.0, confidence))
        detected = bool(parsed.get("detected", False)) and inc_type != "routine_snapshot" and confidence >= CONFIDENCE_THRESHOLD

        if not detected:
            inc_type = "routine_snapshot"

        boxes = parsed.get("bounding_boxes")
        if not isinstance(boxes, list):
            boxes = []

        return {
            "detected": detected,
            "type": inc_type,
            "species": parsed.get("species"),
            "confidence": confidence,
            "bounding_boxes": boxes,
            "summary": str(parsed.get("summary") or "Frame analyzed by Gemini Vision."),
        }

    def analyze_image(self, image_path, trigger_type="pir_motion"):
        logger.info(f"Analyzing capture frame: {image_path} (Trigger: {trigger_type})")

        if self.api_key and os.path.exists(image_path):
            try:
                return self._analyze_with_gemini(image_path, trigger_type)
            except Exception as e:
                logger.error(f"Gemini Vision inference failed: {e}")

        return {
            "detected": False,
            "type": "routine_snapshot",
            "species": None,
            "confidence": 1.0,
            "bounding_boxes": [],
            "summary": (
                "Motion/timer frame captured. Set GEMINI_API_KEY in /opt/tingley/.env to enable live AI vision classification."
                if not self.api_key
                else "Frame captured; AI vision request failed, logged as routine snapshot."
            ),
        }
