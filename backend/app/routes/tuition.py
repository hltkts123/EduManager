from fastapi import APIRouter

from .tuition_billing import router as billing_router
from .tuition_messaging import router as messaging_router
from .tuition_payments import router as payments_router
from .tuition_reminders_routes import router as reminders_router
from .tuition_reset import router as reset_router

# Keep this order: specific static paths (e.g. /payments/consolidated) must be
# registered before parameterised paths (e.g. /payments/{id}).
router = APIRouter(prefix="/tuition", tags=["tuition"])
router.include_router(messaging_router)
router.include_router(billing_router)
router.include_router(payments_router)
router.include_router(reminders_router)
router.include_router(reset_router)
