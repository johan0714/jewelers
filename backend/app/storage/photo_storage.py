import hashlib
from pathlib import Path
from typing import Protocol

import boto3
from botocore.exceptions import ClientError

from app.core.config import get_settings
from app.core.exceptions import ApiError


def compute_sha256_hex(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def detect_allowed_image_mime(data: bytes) -> str:
    """Validates actual file magic bytes (WebP, JPEG, PNG) to prevent unauthorized uploads."""
    if len(data) >= 12 and data[0:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp"
    if len(data) >= 3 and data[0:3] == b"\xff\xd8\xff":
        return "image/jpeg"
    if len(data) >= 8 and data[0:8] == b"\x89PNG\r\n\x1a\n":
        return "image/png"
    raise ApiError(400, "INVALID_IMAGE_FORMAT", "Archivo rechazado: solo se permiten imágenes WebP, JPEG o PNG válidas.")


class PhotoStorageBackend(Protocol):
    def put_object(self, key: str, data: bytes, content_type: str) -> None: ...
    def get_object(self, key: str) -> bytes | None: ...
    def exists(self, key: str) -> bool: ...


class LocalPrivateStorage:
    """Private filesystem storage for development without S3/MinIO (never inside PostgreSQL)."""

    def __init__(self, base_dir: str) -> None:
        self.base_path = Path(base_dir).resolve()
        self.base_path.mkdir(parents=True, exist_ok=True)

    def _safe_path(self, key: str) -> Path:
        clean = Path(key.lstrip("/"))
        full = (self.base_path / clean).resolve()
        if not str(full).startswith(str(self.base_path)):
            raise ApiError(400, "INVALID_STORAGE_KEY", "Clave de almacenamiento inválida.")
        return full

    def put_object(self, key: str, data: bytes, content_type: str) -> None:  # noqa: ARG002
        target = self._safe_path(key)
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(data)

    def get_object(self, key: str) -> bytes | None:
        target = self._safe_path(key)
        if not target.is_file():
            return None
        return target.read_bytes()

    def exists(self, key: str) -> bool:
        return self._safe_path(key).is_file()


class S3PrivateStorage:
    """Private S3-compatible Object Storage (AWS S3, Cloudflare R2, Backblaze B2, MinIO)."""

    def __init__(
        self,
        bucket: str,
        region: str,
        endpoint_url: str,
        access_key: str,
        secret_key: str,
    ) -> None:
        self.bucket = bucket
        self.client = boto3.client(
            "s3",
            region_name=region,
            endpoint_url=endpoint_url or None,
            aws_access_key_id=access_key or None,
            aws_secret_access_key=secret_key or None,
        )

    def put_object(self, key: str, data: bytes, content_type: str) -> None:
        self.client.put_object(
            Bucket=self.bucket,
            Key=key,
            Body=data,
            ContentType=content_type,
        )

    def get_object(self, key: str) -> bytes | None:
        try:
            resp = self.client.get_object(Bucket=self.bucket, Key=key)
            return resp["Body"].read()
        except ClientError as exc:
            if exc.response.get("Error", {}).get("Code") in {"NoSuchKey", "404"}:
                return None
            raise

    def exists(self, key: str) -> bool:
        try:
            self.client.head_object(Bucket=self.bucket, Key=key)
            return True
        except ClientError:
            return False


_storage_override: PhotoStorageBackend | None = None


def set_storage_override(storage: PhotoStorageBackend | None) -> None:
    global _storage_override
    _storage_override = storage


def get_photo_storage() -> PhotoStorageBackend:
    if _storage_override is not None:
        return _storage_override
    settings = get_settings()
    if settings.storage_backend == "s3":
        return S3PrivateStorage(
            bucket=settings.s3_bucket_name,
            region=settings.s3_region,
            endpoint_url=settings.s3_endpoint_url,
            access_key=settings.s3_access_key_id,
            secret_key=settings.s3_secret_access_key,
        )
    return LocalPrivateStorage(settings.local_storage_path)
