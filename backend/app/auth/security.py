from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Callable

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError
from fastapi import Depends, Header
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.database import get_db
from app.core.exceptions import ApiError
from app.models import Device, User

_hasher = PasswordHasher()
_bearer = HTTPBearer(auto_error=False)


def hash_password(plain_password: str) -> str:
    return _hasher.hash(plain_password)


def verify_password(plain_password: str, password_hash: str) -> bool:
    try:
        return _hasher.verify(password_hash, plain_password)
    except VerifyMismatchError:
        return False


def create_access_token(user: User, device: Device) -> tuple[str, datetime, datetime]:
    settings = get_settings()
    now = datetime.now(timezone.utc)
    expires_at = now + timedelta(minutes=settings.access_token_expire_minutes)
    offline_expires_at = now + timedelta(days=settings.offline_session_expire_days)
    payload = {
        "sub": user.id,
        "username": user.username,
        "role": user.role,
        "device_id": device.id,
        "iat": int(now.timestamp()),
        "exp": int(expires_at.timestamp()),
    }
    token = jwt.encode(payload, settings.require_jwt_secret(), algorithm=settings.jwt_algorithm)
    return token, expires_at, offline_expires_at


@dataclass
class AuthContext:
    user: User
    device: Device


def get_current_auth(
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer),
    x_device_id: str | None = Header(default=None, alias="X-Device-Id"),
    db: Session = Depends(get_db),
) -> AuthContext:
    if credentials is None or not credentials.credentials:
        raise ApiError(401, "UNAUTHORIZED", "Token de autenticación requerido.")

    settings = get_settings()
    try:
        payload = jwt.decode(
            credentials.credentials,
            settings.require_jwt_secret(),
            algorithms=[settings.jwt_algorithm],
        )
    except jwt.ExpiredSignatureError as exc:
        raise ApiError(401, "TOKEN_EXPIRED", "La sesión ha expirado. Inicie sesión nuevamente.") from exc
    except jwt.InvalidTokenError as exc:
        raise ApiError(401, "INVALID_TOKEN", "Token de autenticación inválido.") from exc

    user_id = payload.get("sub")
    token_device_id = payload.get("device_id")
    if not user_id or not token_device_id:
        raise ApiError(401, "INVALID_TOKEN", "Token incompleto.")

    if x_device_id and x_device_id != token_device_id:
        raise ApiError(403, "DEVICE_MISMATCH", "El dispositivo de la solicitud no coincide con la sesión.")

    user = db.get(User, user_id)
    if user is None or not user.is_active:
        raise ApiError(401, "USER_INACTIVE", "Usuario inactivo o inexistente.")

    device = db.get(Device, token_device_id)
    if device is None or device.user_id != user.id:
        raise ApiError(403, "DEVICE_UNKNOWN", "Dispositivo no autorizado.")

    if device.auth_status == "REVOKED":
        raise ApiError(
            403,
            "DEVICE_REVOKED",
            "Este dispositivo fue revocado por un administrador. Sus operaciones locales se conservan, pero no se aceptarán envíos hasta reautorizar.",
        )

    return AuthContext(user=user, device=device)


def require_roles(*allowed_roles: str) -> Callable[[AuthContext], AuthContext]:
    def _checker(auth: AuthContext = Depends(get_current_auth)) -> AuthContext:
        if auth.user.role not in allowed_roles:
            raise ApiError(
                403,
                "FORBIDDEN",
                f"Permisos insuficientes. Se requiere uno de los roles: {', '.join(allowed_roles)}.",
            )
        return auth

    return _checker
