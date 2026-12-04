"""Pydantic request/response models."""
from datetime import date
from typing import List, Optional

from pydantic import BaseModel


class LoginRequest(BaseModel):
    username: str
    password: str


# ---- Entities -------------------------------------------------------
class EntityCreate(BaseModel):
    entity_code: Optional[str] = None          # auto EI-##### if blank
    name: str
    entity_type: str = "client"
    # Entity Details
    registration_type: str = "Corporate"       # Corporate | Individual
    source: Optional[str] = ""
    source_details: Optional[str] = ""
    street_address: Optional[str] = ""
    area_zone: Optional[str] = ""
    po_box: Optional[str] = ""
    city: Optional[str] = ""
    country: Optional[str] = ""
    phone: Optional[str] = ""
    contact_email: Optional[str] = ""
    # Corporate Details
    trade_license_no: Optional[str] = ""
    trading_name: Optional[str] = ""
    trn_number: Optional[str] = ""
    industry_class: Optional[str] = ""
    industry_segment: Optional[str] = ""
    domain_name: Optional[str] = ""
    corporate_type: Optional[str] = ""
    number_of_lives: Optional[int] = None
    is_group_entity: bool = False
    parent_id: Optional[int] = None
    # Servicing Team
    servicing_team: Optional[List[dict]] = None
    status: str = "active"


class EntityUpdate(BaseModel):
    name: Optional[str] = None
    entity_type: Optional[str] = None
    registration_type: Optional[str] = None
    source: Optional[str] = None
    source_details: Optional[str] = None
    street_address: Optional[str] = None
    area_zone: Optional[str] = None
    po_box: Optional[str] = None
    city: Optional[str] = None
    country: Optional[str] = None
    phone: Optional[str] = None
    contact_email: Optional[str] = None
    trade_license_no: Optional[str] = None
    trading_name: Optional[str] = None
    trn_number: Optional[str] = None
    industry_class: Optional[str] = None
    industry_segment: Optional[str] = None
    domain_name: Optional[str] = None
    corporate_type: Optional[str] = None
    number_of_lives: Optional[int] = None
    is_group_entity: Optional[bool] = None
    parent_id: Optional[int] = None
    servicing_team: Optional[List[dict]] = None
    status: Optional[str] = None


class EntityImport(BaseModel):
    """Bulk import payload: a list of candidate entity rows."""
    entities: List[EntityCreate]


class PolicyCreate(BaseModel):
    policy_number: Optional[str] = None     # auto PO-YY-##### if blank
    insured_name: str
    entity_id: Optional[int] = None
    line_of_business: str = "corporate_risk"  # motor | corporate_risk | people_solutions
    product: str
    insurer: str
    inception_date: date
    expiry_date: date
    premium: float = 0
    currency: str = "USD"
    status: str = "active"               # active | lapsed | cancelled


class PolicyUpdate(BaseModel):
    insured_name: Optional[str] = None
    entity_id: Optional[int] = None
    line_of_business: Optional[str] = None
    product: Optional[str] = None
    insurer: Optional[str] = None
    inception_date: Optional[date] = None
    expiry_date: Optional[date] = None
    premium: Optional[float] = None
    currency: Optional[str] = None
    status: Optional[str] = None


class EndorsementCreate(BaseModel):
    policy_id: int
    type_id: int
    effective_date: date
    description: Optional[str] = ""
    premium_adjustment: float = 0
    reason: Optional[str] = ""
    meta: Optional[dict] = None     # rich Issue-Endorsement fields
    status: str = "draft"          # draft | pending


class EndorsementUpdate(BaseModel):
    type_id: Optional[int] = None
    effective_date: Optional[date] = None
    description: Optional[str] = None
    premium_adjustment: Optional[float] = None
    reason: Optional[str] = None
    meta: Optional[dict] = None
    status: Optional[str] = None


class DocumentCreate(BaseModel):
    file_name: str
    note: Optional[str] = ""
    folder_id: Optional[int] = None
    document_type: Optional[str] = ""
    size_kb: Optional[int] = None
    expiry_date: Optional[str] = None
    uploaded_by: Optional[str] = ""


class FolderCreate(BaseModel):
    name: str


# ---- Claims ---------------------------------------------------------
class ClaimCreate(BaseModel):
    policy_id: int
    claim_type: Optional[str] = ""
    date_of_loss: date
    reported_date: Optional[date] = None
    description: Optional[str] = ""
    amount_claimed: float = 0
    amount_approved: float = 0
    status: str = "open"           # open|under_review|approved|settled|rejected


class ClaimUpdate(BaseModel):
    claim_type: Optional[str] = None
    date_of_loss: Optional[date] = None
    reported_date: Optional[date] = None
    description: Optional[str] = None
    amount_claimed: Optional[float] = None
    amount_approved: Optional[float] = None
    status: Optional[str] = None
