from pydantic import BaseModel, Field


class LoginRequest(BaseModel):
    username: str = Field(..., min_length=2, max_length=64)
    password: str = Field(..., min_length=4, max_length=128)


class UserOut(BaseModel):
    id: int
    username: str
    full_name: str
    role: str
    is_active: bool

    model_config = {"from_attributes": True}


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserOut


class UserCreateIn(BaseModel):
    username: str = Field(..., min_length=2, max_length=64)
    full_name: str = Field(..., min_length=2, max_length=120)
    password: str = Field(..., min_length=4, max_length=128)
    role: str = Field(default="staff", pattern="^(manager|staff|cashier)$")


class UserUpdateIn(BaseModel):
    full_name: str | None = Field(default=None, min_length=2, max_length=120)
    role: str | None = Field(default=None, pattern="^(manager|staff|cashier)$")
    is_active: bool | None = None
    password: str | None = Field(default=None, min_length=4, max_length=128)

