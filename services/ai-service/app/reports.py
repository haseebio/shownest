"""Weekly PDF report (Matplotlib).

Data comes only from the api: ``GET {API_URL}/internal/analytics/weekly``
with the ``x-internal-key`` header and a timeout. The renderer draws
exactly what the api returned — leads per day, leads by status, viewings
by status — and invents nothing. When the api returns no data, the PDF is
an honest "no data yet" page. Upstream failure raises
``ReportUpstreamError`` so the endpoint answers a clean 502 JSON.

Accepted payload shapes (tolerant reader, api is the source of truth):
``leadsDaily``/``leadsByDay``/``dailyLeads`` as [{date, count}];
``leadsByStatus``/``viewingsByStatus`` as [{status, count}] or
{status: count}; date range as dateFrom/dateTo (or from/to,
startDate/endDate).
"""

from __future__ import annotations

import io
import logging
import os
from datetime import date

os.environ.setdefault("MPLCONFIGDIR", "/tmp/matplotlib")

import httpx
import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402
from matplotlib.backends.backend_pdf import PdfPages  # noqa: E402

from .config import Settings  # noqa: E402

logger = logging.getLogger("ai-service.reports")

_BAR_COLOR = "#2563eb"
_BAR_COLOR_ALT = "#0f766e"


class ReportUpstreamError(Exception):
    """Weekly analytics fetch failed; message is safe to show clients."""


async def fetch_weekly_analytics(
    tenant_id: str,
    settings: Settings,
    transport: httpx.AsyncBaseTransport | None = None,
) -> dict:
    headers = {}
    if settings.internal_api_key:
        headers["x-internal-key"] = settings.internal_api_key
    try:
        async with httpx.AsyncClient(
            timeout=settings.api_timeout_seconds,
            transport=transport,
            trust_env=False,
        ) as client:
            response = await client.get(
                f"{settings.api_url}/internal/analytics/weekly",
                params={"tenantId": tenant_id},
                headers=headers,
            )
    except httpx.HTTPError as exc:
        logger.warning("Weekly analytics request failed: %s", exc)
        raise ReportUpstreamError("Weekly report data is unavailable") from exc
    if response.status_code != 200:
        logger.warning(
            "Weekly analytics returned %s: %s",
            response.status_code,
            response.text[:200],
        )
        raise ReportUpstreamError("Weekly report data is unavailable")
    try:
        payload = response.json()
    except ValueError as exc:
        raise ReportUpstreamError("Weekly report data is unavailable") from exc
    if not isinstance(payload, dict):
        raise ReportUpstreamError("Weekly report data is unavailable")
    return payload


def _series(payload: dict, keys: tuple[str, ...], label_key: str) -> list[tuple[str, float]]:
    """Normalize [{label, count}] or {label: count} into (label, count)."""
    raw = None
    for key in keys:
        if payload.get(key) is not None:
            raw = payload[key]
            break
    items: list[tuple[str, float]] = []
    if isinstance(raw, dict):
        pairs = list(raw.items())
    elif isinstance(raw, list):
        pairs = [
            (
                entry.get(label_key, entry.get("label", "")) if isinstance(entry, dict) else "",
                entry.get("count", 0) if isinstance(entry, dict) else 0,
            )
            for entry in raw
        ]
    else:
        return items
    for label, count in pairs:
        if isinstance(count, bool) or not isinstance(count, (int, float)):
            continue
        items.append((str(label), float(count)))
    return items


def _date_range(payload: dict) -> str:
    start = payload.get("dateFrom") or payload.get("from") or payload.get("startDate")
    end = payload.get("dateTo") or payload.get("to") or payload.get("endDate")
    if start and end:
        return f"{start} to {end}"
    return f"Generated {date.today().isoformat()}"


def _bar_chart(ax, title: str, items: list[tuple[str, float]], color: str) -> None:
    labels = [label for label, _ in items]
    values = [value for _, value in items]
    bars = ax.bar(labels, values, color=color)
    ax.set_title(title, fontsize=12, loc="left")
    ax.set_ylabel("Count")
    ax.spines[["top", "right"]].set_visible(False)
    ax.yaxis.set_major_locator(plt.MaxNLocator(integer=True))
    for bar, value in zip(bars, values):
        ax.text(
            bar.get_x() + bar.get_width() / 2,
            bar.get_height(),
            f"{value:g}",
            ha="center",
            va="bottom",
            fontsize=9,
        )
    if len(labels) > 6:
        plt.setp(ax.get_xticklabels(), rotation=30, ha="right")


def render_weekly_pdf(payload: dict) -> bytes:
    """Render the weekly report PDF from api analytics payload only."""
    leads_daily = _series(payload, ("leadsDaily", "leadsByDay", "dailyLeads"), "date")
    leads_by_status = _series(payload, ("leadsByStatus",), "status")
    viewings_by_status = _series(payload, ("viewingsByStatus",), "status")
    has_data = any(
        value > 0
        for series in (leads_daily, leads_by_status, viewings_by_status)
        for _, value in series
    ) or bool(leads_daily or leads_by_status or viewings_by_status)

    buffer = io.BytesIO()
    with PdfPages(buffer) as pdf:
        if not has_data:
            fig, ax = plt.subplots(figsize=(8.27, 11.69))
            ax.axis("off")
            ax.text(0.5, 0.62, "ShowNest weekly report", ha="center", fontsize=20)
            ax.text(0.5, 0.57, _date_range(payload), ha="center", fontsize=12)
            ax.text(
                0.5,
                0.48,
                "No data yet for this period.\n"
                "Leads and viewings will appear here once they arrive.",
                ha="center",
                fontsize=12,
            )
            pdf.savefig(fig)
            plt.close(fig)
            return buffer.getvalue()

        fig, axes = plt.subplots(3, 1, figsize=(8.27, 11.69))
        fig.suptitle("ShowNest weekly report", fontsize=18, x=0.07, ha="left")
        fig.text(0.07, 0.94, _date_range(payload), fontsize=11)
        charts = [
            ("Leads per day", leads_daily, _BAR_COLOR),
            ("Leads by status", leads_by_status, _BAR_COLOR_ALT),
            ("Viewings by status", viewings_by_status, _BAR_COLOR),
        ]
        for ax, (title, items, color) in zip(axes, charts):
            if items:
                _bar_chart(ax, title, items, color)
            else:
                ax.axis("off")
                ax.set_title(title, fontsize=12, loc="left")
                ax.text(0.5, 0.5, "No data yet", ha="center", fontsize=11)
        fig.tight_layout(rect=(0, 0, 1, 0.93))
        pdf.savefig(fig)
        plt.close(fig)
    return buffer.getvalue()
