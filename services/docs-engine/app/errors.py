"""Errors that cross the HTTP boundary with a stable code and a Hebrew message."""


class EngineError(Exception):
    def __init__(self, code: str, message: str, status: int = 400, message_he: str | None = None):
        super().__init__(message)
        self.code = code
        self.message = message
        self.status = status
        self.message_he = message_he or message

    def to_dict(self) -> dict:
        return {"code": self.code, "message": self.message, "message_he": self.message_he, "status": self.status}

    @classmethod
    def from_dict(cls, data: dict) -> "EngineError":
        return cls(data.get("code", "error"), data.get("message", ""), int(data.get("status", 400)), data.get("message_he"))


def bad_request(message: str, message_he: str = "הבקשה אינה תקינה") -> EngineError:
    return EngineError("bad_request", message, 400, message_he)


def unsupported(message: str) -> EngineError:
    return EngineError("unsupported_format", message, 415, "סוג הקובץ אינו נתמך")


def corrupt(message: str) -> EngineError:
    return EngineError("corrupt_input", message, 422, "לא ניתן לקרוא את הקובץ")


def too_large(message: str) -> EngineError:
    return EngineError("input_too_large", message, 413, "הקובץ גדול מדי")
