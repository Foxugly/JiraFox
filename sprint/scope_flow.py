"""
Sprint scope flow: the status of each issue on entering the sprint (at the start for the planned
ones, when it was added for the others), where the sprint's issues came from (planned at the start
or added during the sprint), how they ended (Jira's sprint report buckets) and their status at the
sprint end.

Built from Jira's sprint report, which already knows which issues were added after the start;
statuses at the start and end are rebuilt from each issue's changelog.
"""

import re
from datetime import datetime

from django.utils.translation import gettext as _

from jiramodule.status import CANONICAL_ORDER

from .logged_report import parse_jira_datetime, status_at
from .report_metrics import is_closed, is_started_status

PLANNED = "planned"
ADDED = "added"
ORIGINS = (PLANNED, ADDED)

# Jira sprint report buckets, in display order.
OUTCOMES = (
    ("completedIssues", "done"),
    ("issuesNotCompletedInCurrentSprint", "not_done"),
    ("puntedIssues", "removed"),
)

# Diagram node of an outcome: issues removed from the sprint were not completed either, so they
# share that node; their own outcome stays "removed" everywhere else.
DIAGRAM_OUTCOMES = {"removed": "not_done"}

# Issues already done outside the sprint (done before being put in it, or closed in another
# sprint): no work of this sprint, so left out of every figure and only listed.
DONE_ELSEWHERE_BUCKET = "issuesCompletedInAnotherSprint"

# Completion rates: planned issues, added issues, all of them.
COMPLETION_GROUPS = (PLANNED, ADDED, "all")

# Diagram columns, left to right.
COLUMNS = {"start": 0, "origin": 1, "outcome": 2, "end": 3}

# Start node of the planned issues whose status at the sprint start is unknown ("No status").
START_NO_STATUS = "start:"

# Status order of the stability matrix: by Jira category, then the usual workflow order.
CATEGORY_ORDER = {"new": 0, "indeterminate": 1, "done": 2}


def build_scope_flow(
    report: dict,
    issue_url,
    histories: dict[str, dict] | None = None,
    start: datetime | None = None,
    end: datetime | None = None,
    status_categories: dict[str, str] | None = None,
    sprint_id: int | None = None,
    started_statuses: list[str] | tuple[str, ...] = (),
) -> dict:
    """
    Nodes are keyed "start:<status>", "origin:<x>", "outcome:<x>" and "end:<status>" so a status
    never collides with an outcome; removed issues flow through "outcome:not_done". Flows are ticket
    counts: status on entering the sprint -> origin, origin -> outcome, then outcome -> status at
    the sprint end.

    Without `histories` (or for an issue missing from it) the end status is the current one and
    the entry status is unknown. With histories, an issue whose entry status is unknown flows from
    START_NO_STATUS. `status_start` (the status at the sprint start, planned issues only) is kept
    for the AI dossier.

    `status_entry` is the status when the issue entered the sprint (its start for planned issues,
    or its creation if Jira counts it planned though created later) and `moved` whether its status
    changed between then and the end, for the stability tab.

    `started_statuses` are counted as started (Jira's "In Progress" category) even if Jira puts
    them in its To Do category.
    """
    added_keys = set((report.get("issueKeysAddedDuringSprint") or {}).keys())
    statuses = (report.get("entityData") or {}).get("statuses") or {}
    categories = dict(status_categories or {})
    histories = histories or {}

    issues = []
    for bucket, outcome in OUTCOMES:
        for raw in report.get(bucket) or []:
            status = statuses.get(str(raw.get("statusId"))) or {}
            current = status.get("statusName") or str(raw.get("statusId") or "?")
            category = ((status.get("status") or {}).get("statusCategory") or {}).get("key")
            if category:
                categories.setdefault(current, category)

            key = raw.get("key")
            origin = ADDED if key in added_keys else PLANNED
            history = histories.get(key)
            status_start = status_at(history, start) if history and start and origin == PLANNED else None
            status_end = (status_at(history, end) if history and end else None) or current
            entered = entered_at(history, origin, sprint_id, start, end) if history and start and end else None
            created = parse_jira_datetime(history.get("created")) if history else None
            issues.append(
                {
                    "key": key,
                    "summary": raw.get("summary") or "",
                    "type": raw.get("typeName") or "",
                    "assignee": raw.get("assigneeName") or "",
                    "origin": origin,
                    "outcome": outcome,
                    "status_start": status_start,
                    "status_end": status_end,
                    "status_current": current,
                    "status_entry": status_at(history, entered) if entered else None,
                    "moved": status_moved(history, entered, end) if entered else None,
                    "url": issue_url(key),
                    # Planned for Jira, yet created after the sprint start.
                    "created_after_start": bool(origin == PLANNED and start and created and created > start),
                    "created": history.get("created") if history else None,
                }
            )

    wanted = {name.casefold() for name in started_statuses}
    for name in {issue[side] for issue in issues for side in ("status_start", "status_end", "status_entry")} | set(categories):
        if name and name.casefold() in wanted and categories.get(name) != "done":
            categories[name] = "indeterminate"

    counts: dict[tuple[str, str], int] = {}
    for issue in issues:
        outcome = DIAGRAM_OUTCOMES.get(issue["outcome"], issue["outcome"])
        steps = [
            (f"origin:{issue['origin']}", f"outcome:{outcome}"),
            (f"outcome:{outcome}", f"end:{issue['status_end']}"),
        ]
        if issue["status_entry"] or histories:
            steps.insert(0, (f"start:{issue['status_entry'] or ''}", f"origin:{issue['origin']}"))
        for step in steps:
            counts[step] = counts.get(step, 0) + 1

    done_elsewhere = [
        {"key": raw.get("key"), "summary": raw.get("summary") or "", "url": issue_url(raw.get("key"))}
        for raw in report.get(DONE_ELSEWHERE_BUCKET) or []
    ]
    completion = completion_rates(issues, categories)
    flows = [{"from": source, "to": target, "flow": count} for (source, target), count in counts.items()]
    nodes = {node for flow in flows for node in (flow["from"], flow["to"])}
    return {
        "flows": flows,
        "columns": {node: COLUMNS[node.split(":", 1)[0]] for node in nodes},
        "status_categories": categories,
        "issues": issues,
        "done_elsewhere": done_elsewhere,
        "totals": {origin: sum(1 for issue in issues if issue["origin"] == origin) for origin in ORIGINS},
        "completion": completion,
        "stability": stability_rates(issues, categories) if histories else stability_rates([], categories),
        "status_order": status_order(issues, categories),
        "has_history": bool(histories),
    }


def consistency_errors(scope: dict) -> list[str]:
    """
    The figures of `scope` that do not add up: every rate must count the issues of its badge and
    every diagram node must pass on all the issues it receives. Empty when all is well.
    """
    issues = scope["issues"]
    sizes = {group: scope["totals"].get(group, 0) for group in ORIGINS}
    sizes["all"] = len(issues)
    errors = []
    if sum(scope["totals"].values()) != len(issues):
        errors.append(_("Planned and added issues do not add up to the %(count)s issues.") % {"count": len(issues)})
    for group in COMPLETION_GROUPS:
        rate = scope["completion"][group]
        if (
            rate["total"] != sizes[group]
            or not 0 <= rate["done"] <= rate["started"] <= rate["total"]
            or len(rate["not_started"]) != rate["total"] - rate["started"]
            or len(rate["not_done"]) != rate["total"] - rate["done"]
        ):
            errors.append(_("Closed rate (%(group)s) does not add up.") % {"group": group})
        rate = scope["stability"][group]
        expected = sizes[group] if scope["has_history"] else 0
        if rate["compared"] != expected or not 0 <= rate["still"] <= rate["same"] <= rate["compared"]:
            errors.append(_("Unchanged rate (%(group)s) does not add up.") % {"group": group})

    inflow: dict[str, int] = {}
    outflow: dict[str, int] = {}
    for flow in scope["flows"]:
        outflow[flow["from"]] = outflow.get(flow["from"], 0) + flow["flow"]
        inflow[flow["to"]] = inflow.get(flow["to"], 0) + flow["flow"]
    origins = sum(count for node, count in outflow.items() if node.startswith("origin:"))
    ends = sum(count for node, count in inflow.items() if node.startswith("end:"))
    outcomes_balanced = all(
        inflow.get(node, 0) == count for node, count in outflow.items() if node.startswith("outcome:")
    )
    starts = sum(count for node, count in outflow.items() if node.startswith("start:"))
    if origins != len(issues) or ends != len(issues) or not outcomes_balanced or (
        scope["has_history"] and starts != len(issues)
    ):
        errors.append(_("The flow diagram does not add up."))
    return errors


def completion_rates(issues: list[dict], status_categories: dict[str, str]) -> dict[str, dict]:
    """
    Per group: issues closed in the sprint out of the issues started by its end (not "To Do"), and
    out of all the group's issues, whatever Jira's bucket: an issue removed from the sprint still
    counts by its status at the end.
    """
    rates = {}
    for group in COMPLETION_GROUPS:
        done = started = total = 0
        not_started = []
        not_done = []
        for issue in issues:
            if group != "all" and issue["origin"] != group:
                continue
            total += 1
            if is_closed(issue, status_categories):
                done += 1
            else:
                not_done.append(issue["key"])
                if not is_started_status(issue["status_end"], status_categories):
                    not_started.append(issue["key"])
                    continue
            started += 1
        rates[group] = {
            "done": done,
            "started": started,
            "percent": _percent(done, started),
            "total": total,
            "percent_total": _percent(done, total),
            "percent_started": _percent(started, total),
            # The complements, so that the two parts of a bar always add up to 100 %.
            "percent_not_started": _complement(_percent(started, total)),
            "percent_not_done": _complement(_percent(done, total)),
            "not_started": not_started,
            "not_done": not_done,
        }
    return rates


def _complement(percent: int | None) -> int | None:
    return None if percent is None else 100 - percent


def _percent(part: int, whole: int) -> int | None:
    return round(100 * part / whole) if whole else None


def entered_at(history: dict, origin: str, sprint_id: int | None, start: datetime, end: datetime) -> datetime:
    """
    When the issue entered the sprint: its start for a planned issue (or its creation if later:
    Jira counts as planned an issue created in the sprint before it was started); for an added one,
    the last time its Sprint field gained this sprint before the end, else its creation, never
    before the start.
    """
    if origin == PLANNED:
        created = parse_jira_datetime(history.get("created"))
        return max(start, created) if created else start
    sprint = str(sprint_id)
    additions = [
        at
        for change in history.get("sprint_changes") or []
        if sprint in _sprint_ids(change.get("to")) and sprint not in _sprint_ids(change.get("from"))
        if (at := parse_jira_datetime(change.get("at"))) and at <= end
    ]
    moment = max(additions) if additions else parse_jira_datetime(history.get("created"))
    return max(start, moment) if moment else start


def _sprint_ids(value) -> set[str]:
    # Jira gives the sprints of a Sprint change as a list of ids: "2440, 2446".
    return set(re.findall(r"\d+", str(value or "")))


def status_moved(history: dict, since: datetime, end: datetime) -> bool:
    """Whether the status changed at least once between `since` and `end`."""
    return any(
        (at := parse_jira_datetime(change.get("at"))) and since < at <= end
        for change in history.get("status_changes") or []
    )


def stability_rates(issues: list[dict], status_categories: dict[str, str]) -> dict[str, dict]:
    """
    Per group: issues in the same status on entering the sprint and at its end, out of all the
    group's issues (done ones included); an unknown entry status ("No status") counts as changed.
    `still` ones never changed status meanwhile, `back` ones changed and came back to it.
    """
    rates = {}
    for group in COMPLETION_GROUPS:
        same = still = compared = 0
        for issue in issues:
            entry = issue["status_entry"]
            if group != "all" and issue["origin"] != group:
                continue
            compared += 1
            if entry and entry == issue["status_end"]:
                same += 1
                still += not issue["moved"]
        rates[group] = {
            "same": same,
            "still": still,
            "back": same - still,
            "compared": compared,
            "percent": _percent(same, compared),
        }
    return rates


def status_order(issues: list[dict], status_categories: dict[str, str]) -> list[str]:
    """The entry and end statuses of the issues, To Do-like first and done-like last."""
    statuses = {issue[side] for issue in issues for side in ("status_entry", "status_end") if issue[side]}
    canonical = {name.casefold(): index for index, name in enumerate(CANONICAL_ORDER)}
    return sorted(
        statuses,
        key=lambda name: (
            CATEGORY_ORDER.get(status_categories.get(name), 1),
            canonical.get(name.casefold(), len(canonical)),
            name,
        ),
    )
