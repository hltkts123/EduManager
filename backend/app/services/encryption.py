"""
Encryption service sử dụng Fernet (cryptography library).
Dùng để mã hoá OAuth token trước khi lưu DB.

QUAN TRỌNG:
- Key phải được lưu trong ENCRYPTION_KEY env variable.
- Nếu chưa có key: production chặn khởi động, dev/test sinh ephemeral key trong RAM.
- Không bao giờ log token hoặc key.
"""
from cryptography.fernet import Fernet, InvalidToken
from ..config import settings
import logging

logger = logging.getLogger(__name__)

# Cache fernet instance
_fernet: Fernet | None = None


def _get_fernet() -> Fernet:
    global _fernet
    if _fernet is None:
        if settings.ENCRYPTION_KEY:
            key = settings.ENCRYPTION_KEY.encode()
        else:
            if settings.ENVIRONMENT.lower() == "production":
                raise RuntimeError("ENCRYPTION_KEY bắt buộc phải được cấu hình trong production.")
            # Sinh key tạm trong RAM: không bao giờ có key cứng trong nguồn.
            logger.warning(
                "[encryption] ENCRYPTION_KEY chưa được cấu hình. "
                "Đang tạo ephemeral key tạm thời trong bộ nhớ cho phiên làm việc này."
            )
            key = Fernet.generate_key()
        _fernet = Fernet(key)
    return _fernet


def encrypt(plaintext: str) -> str:
    """Mã hoá chuỗi plaintext, trả về chuỗi mã hoá base64."""
    if not plaintext:
        raise ValueError("Không thể mã hoá chuỗi rỗng")
    f = _get_fernet()
    return f.encrypt(plaintext.encode()).decode()


def decrypt(encrypted: str) -> str:
    """Giải mã chuỗi mã hoá, trả về plaintext."""
    if not encrypted:
        raise ValueError("Không thể giải mã chuỗi rỗng")
    f = _get_fernet()
    try:
        return f.decrypt(encrypted.encode()).decode()
    except InvalidToken as e:
        raise ValueError("Token không hợp lệ hoặc key đã thay đổi") from e
