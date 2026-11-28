import threading
from pathlib import Path

import cv2
import numpy as np

MODELS = Path(__file__).parent / "models"
MATCH = 0.363
_lock = threading.Lock()
_nets = None


class FaceError(ValueError):
    pass


def _load():
    global _nets
    if _nets is None:
        _nets = (cv2.FaceDetectorYN.create(str(MODELS / "face_detection_yunet_2023mar.onnx"), "", (320, 320), 0.7, 0.3, 50),
                 cv2.FaceRecognizerSF.create(str(MODELS / "face_recognition_sface_2021dec.onnx"), ""))
    return _nets


def prepare(data: bytes):
    """Returns (normalised JPEG bytes, face embedding) for a photo with exactly one face."""
    img = cv2.imdecode(np.frombuffer(data, np.uint8), cv2.IMREAD_COLOR) if data else None
    if img is None:
        raise FaceError("That file is not a readable photo")
    h, w = img.shape[:2]
    scale = 800 / max(h, w)
    if scale < 1:
        img = cv2.resize(img, (int(w * scale), int(h * scale)))
    with _lock:
        det, rec = _load()
        det.setInputSize((img.shape[1], img.shape[0]))
        _, faces = det.detect(img)
        count = 0 if faces is None else len(faces)
        if count == 0:
            raise FaceError("No face was found. Face the camera in good light.")
        if count > 1:
            raise FaceError("More than one face was found. Only you should be in the photo.")
        vec = rec.feature(rec.alignCrop(img, faces[0])).flatten()
    _, jpeg = cv2.imencode(".jpg", img, [cv2.IMWRITE_JPEG_QUALITY, 88])
    return jpeg.tobytes(), (vec / np.linalg.norm(vec)).tolist()


def same_person(a, b) -> bool:
    return float(np.dot(a, b)) >= MATCH
