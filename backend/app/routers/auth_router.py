from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from ..core.database import get_db
from ..core.security import get_current_user, require_roles
from ..schemas.auth import LoginRequest, TokenResponse, UserCreateIn, UserOut, UserUpdateIn
from ..services.auth_service import authenticate_user, create_user, list_users, update_user

router = APIRouter(prefix="/api/v1/auth", tags=["Authentication & Users"])


@router.post("/login", response_model=TokenResponse)
def login(payload: LoginRequest, db: Session = Depends(get_db)):
    return authenticate_user(db, payload.username, payload.password)


@router.get("/me", response_model=UserOut)
def get_me(current_user=Depends(get_current_user)):
    return current_user


@router.get("/users", response_model=list[UserOut])
def get_users(_manager=Depends(require_roles(["manager"])), db: Session = Depends(get_db)):
    return list_users(db)


@router.post("/users", response_model=UserOut)
def add_user(
    payload: UserCreateIn,
    _manager=Depends(require_roles(["manager"])),
    db: Session = Depends(get_db),
):
    return create_user(db, payload)


@router.patch("/users/{user_id}", response_model=UserOut)
def edit_user(
    user_id: int,
    payload: UserUpdateIn,
    manager=Depends(require_roles(["manager"])),
    db: Session = Depends(get_db),
):
    return update_user(db, user_id, payload, actor_id=manager.id)

