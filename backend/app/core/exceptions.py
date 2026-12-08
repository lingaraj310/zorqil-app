from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

from .logging_config import logger, trace_id_ctx


class InventraError(Exception):
    """Domain-level error carrying an explicit machine-readable code and HTTP status."""

    def __init__(self, code: str, message: str, status_code: int = 400):
        self.code = code
        self.message = message
        self.status_code = status_code
        super().__init__(message)


def register_exception_handlers(app: FastAPI) -> None:
    """Register unified JSON error handlers returning {code, message, trace_id}."""

    @app.exception_handler(InventraError)
    async def handle_inventra_error(_request: Request, exc: InventraError):
        trace_id = trace_id_ctx.get("-")
        logger.warning(f"{exc.code}: {exc.message}")
        return JSONResponse(
            status_code=exc.status_code,
            content={"code": exc.code, "message": exc.message, "trace_id": trace_id},
        )

    @app.exception_handler(RequestValidationError)
    async def handle_validation_error(_request: Request, exc: RequestValidationError):
        trace_id = trace_id_ctx.get("-")
        logger.warning(f"VALIDATION_ERROR: {exc.errors()}")
        return JSONResponse(
            status_code=422,
            content={
                "code": "VALIDATION_ERROR",
                "message": "Invalid request payload",
                "details": exc.errors(),
                "trace_id": trace_id,
            },
        )

    @app.exception_handler(Exception)
    async def handle_unexpected_error(_request: Request, exc: Exception):
        trace_id = trace_id_ctx.get("-")
        logger.exception(f"UNHANDLED_ERROR: {exc}")
        return JSONResponse(
            status_code=500,
            content={
                "code": "INTERNAL_SERVER_ERROR",
                "message": "Unexpected server error. Check inventra.log with trace_id.",
                "trace_id": trace_id,
            },
        )

