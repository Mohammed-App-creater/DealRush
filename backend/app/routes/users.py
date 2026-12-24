from fastapi import APIRouter

from app.controllers import users as c
from app.schemas.common import Page, SkillOut
from app.schemas.users import ClientProfileOut, FreelancerProfileOut, MeOut

router = APIRouter(tags=["users"])

router.get("/me", response_model=MeOut)(c.me)
router.patch("/me", response_model=MeOut)(c.update_me)
router.post("/me/onboarding", response_model=MeOut)(c.onboarding)
router.get("/me/freelancer-profile", response_model=FreelancerProfileOut)(c.get_freelancer_profile)
router.put("/me/freelancer-profile", response_model=FreelancerProfileOut)(c.put_freelancer_profile)
router.get("/me/client-profile", response_model=ClientProfileOut)(c.get_client_profile)
router.put("/me/client-profile", response_model=ClientProfileOut)(c.put_client_profile)
router.get("/freelancers", response_model=Page[FreelancerProfileOut])(c.freelancers)
router.get("/freelancers/{user_id}", response_model=FreelancerProfileOut)(c.freelancer)
router.get("/skills", response_model=list[SkillOut])(c.skills)
