from sqlalchemy import select
from sqlalchemy.orm import Session

from ..core.exceptions import InventraError
from ..core.security import create_access_token, hash_password, verify_password
from ..models.user import User
from ..schemas.auth import UserCreateIn, UserUpdateIn


def authenticate_user(db: Session, username: str, password: str) -> dict:
    """Validate username & password and return JWT token + user profile."""
    user = db.scalar(select(User).where(User.username == username.strip()))
    if not user or not verify_password(password, user.password_hash):
        raise InventraError("AUTH_INVALID_CREDENTIALS", "Invalid username or password", 401)
    if not user.is_active:
        raise InventraError("AUTH_USER_INACTIVE", "User account is disabled", 403)

    token = create_access_token(
        user_id=user.id,
        username=user.username,
        role=user.role,
        full_name=user.full_name,
    )
    return {"access_token": token, "token_type": "bearer", "user": user}


def list_users(db: Session) -> list[User]:
    return db.scalars(select(User).order_by(User.id)).all()


def create_user(db: Session, payload: UserCreateIn) -> User:
    uname = payload.username.strip()
    if db.scalar(select(User).where(User.username == uname)):
        raise InventraError("USERNAME_EXISTS", f"Username '{uname}' already exists", 409)
    user = User(
        username=uname,
        full_name=payload.full_name.strip(),
        password_hash=hash_password(payload.password),
        role=payload.role,
        is_active=True,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    return user


def update_user(db: Session, user_id: int, payload: UserUpdateIn, actor_id: int) -> User:
    user = db.get(User, user_id)
    if not user:
        raise InventraError("USER_NOT_FOUND", f"User id={user_id} not found", 404)
    if user.id == actor_id and payload.is_active is False:
        raise InventraError("CANNOT_DISABLE_SELF", "Managers cannot deactivate their own account", 400)
    if payload.full_name is not None:
        user.full_name = payload.full_name.strip()
    if payload.role is not None:
        user.role = payload.role
    if payload.is_active is not None:
        user.is_active = payload.is_active
    if payload.password is not None:
        user.password_hash = hash_password(payload.password)
    db.commit()
    db.refresh(user)
    return user

