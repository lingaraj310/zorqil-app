import logging
import os
from contextvars import ContextVar
from logging.handlers import RotatingFileHandler

trace_id_ctx: ContextVar[str] = ContextVar("trace_id", default="-")


class TraceIdFilter(logging.Filter):
    """Injects current request trace_id into every log record."""

    def filter(self, record: logging.LogRecord) -> bool:
        record.trace_id = trace_id_ctx.get("-")
        return True


def setup_logging() -> logging.Logger:
    """Configure console + rotating file logging in backend/logs/inventra.log."""
    os.makedirs("logs", exist_ok=True)
    logger = logging.getLogger("inventra")
    if logger.handlers:
        return logger

    logger.setLevel(logging.INFO)
    fmt = logging.Formatter(
        "%(asctime)s | %(levelname)-8s | trace=%(trace_id)s | %(name)s | %(message)s"
    )
    trace_filter = TraceIdFilter()

    console = logging.StreamHandler()
    console.setFormatter(fmt)
    console.addFilter(trace_filter)

    file_handler = RotatingFileHandler(
        "logs/inventra.log", maxBytes=2 * 1024 * 1024, backupCount=3, encoding="utf-8"
    )
    file_handler.setFormatter(fmt)
    file_handler.addFilter(trace_filter)

    logger.addHandler(console)
    logger.addHandler(file_handler)
    return logger


logger = setup_logging()

