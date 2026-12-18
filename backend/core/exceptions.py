from rest_framework import exceptions
from rest_framework.views import exception_handler as drf_exception_handler


def exception_handler(exc, context):
    response = drf_exception_handler(exc, context)
    if response is None:
        return None

    code = {
        400: "validation_error",
        401: "not_authenticated",
        403: "permission_denied",
        404: "not_found",
        405: "method_not_allowed",
        429: "throttled",
    }.get(response.status_code, "request_error")
    if isinstance(exc, exceptions.AuthenticationFailed) and exc.get_codes() == "token_invalid":
        code = "token_invalid"
    if isinstance(exc, StoreError):
        code = exc.default_code
    elif response.status_code == 409 and isinstance(exc, exceptions.APIException):
        detail_code = exc.get_codes()
        code = (
            detail_code if isinstance(detail_code, str) and detail_code != "error" else "conflict"
        )
    data = response.data
    message = data.get("detail") if isinstance(data, dict) else None
    error = {"code": code, "message": str(message or "The request could not be completed.")}

    if isinstance(exc, exceptions.ValidationError):
        fields = dict(data) if isinstance(data, dict) else {"non_field_errors": data}
        general = fields.pop("non_field_errors", [])
        error["message"] = " ".join(map(str, general)) or "Check the submitted values."
        if fields:
            error["fields"] = fields
    elif isinstance(exc, exceptions.Throttled) and exc.wait is not None:
        error["details"] = {"retry_after": exc.wait}
    if isinstance(exc, StoreError) and exc.details:
        error["details"] = exc.details
    elif getattr(exc, "details", None):
        error["details"] = exc.details
    response.data = error
    return response


class StoreError(exceptions.APIException):
    def __init__(self, *, details=None):
        self.details = details
        super().__init__()
