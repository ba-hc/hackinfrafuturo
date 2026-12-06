"""Endpoints de tableros diario y semanal."""

from __future__ import annotations

from datetime import date
from typing import Annotated

from fastapi import APIRouter, Query

from app.api.deps import SessionDep
from app.schemas.api import DashboardDailyResponse, DashboardWeeklyResponse
from app.services import dashboard_service

router = APIRouter(tags=["dashboards"])


@router.get("/dashboard/daily", response_model=DashboardDailyResponse)
async def get_daily_dashboard(
    session: SessionDep,
    service_date: Annotated[date, Query(alias="date")],
) -> DashboardDailyResponse:
    return await dashboard_service.get_daily_dashboard(session, service_date)


@router.get("/dashboard/weekly", response_model=DashboardWeeklyResponse)
async def get_weekly_dashboard(
    session: SessionDep,
    start_date: Annotated[date, Query()],
) -> DashboardWeeklyResponse:
    return await dashboard_service.get_weekly_dashboard(session, start_date)
