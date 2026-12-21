#!/usr/bin/env python3
"""
Builds, signs and uploads your personal "Oyal Sync" iOS Shortcut.

The Shortcut reads today's Steps, Active Energy, Weight and Resting Heart Rate from
Apple Health (in fixed units: count, kcal, min, kg, count/min) and POSTs them to Oyal.
Type names must be Apple's internal ones (e.g. "Active Calories", "Exercise Time"), not the Health app labels.

A fresh sync key is generated and baked into the Shortcut, so installing it needs no
setup at all. Because the file contains that key it is NOT put in public/: it is stored
in your D1 database (meta 'healthShortcut') and only served to a signed-in Oyal app via
GET /api/health/shortcut. The key's SHA-256 goes to meta 'healthShortcutKey'.

Usage:  python3 scripts/build-shortcut.py https://oyal.example.workers.dev [--local]
Requires macOS (`shortcuts sign`) and a logged-in wrangler.
"""
import base64
import hashlib
import json
import plistlib
import secrets
import subprocess
import sys
import tempfile
import time
import uuid
from pathlib import Path

args = [a for a in sys.argv[1:] if not a.startswith("--")]
ORIGIN = (args[0] if args else "https://oyal.amjadk.workers.dev").rstrip("/")
LOCAL = "--local" in sys.argv
ROOT = Path(__file__).resolve().parent.parent
KEY = "oyal_sc_" + secrets.token_hex(20)
OBJ = "\ufffc"  # attachment placeholder used by Shortcuts text tokens


def uid():
    return str(uuid.uuid4()).upper()


def output_ref(out_uuid, name, prop=None):
    ref = {"OutputName": name, "OutputUUID": out_uuid, "Type": "ActionOutput"}
    if prop:
        ref["Aggrandizements"] = [{"PropertyName": prop, "Type": "WFPropertyVariableAggrandizement"}]
    return ref


def token_string(text, attachments=None):
    """Text with variables. `attachments` maps a placeholder index in `text` → output_ref."""
    by_range = {}
    for pos, ref in (attachments or {}).items():
        by_range[f"{{{pos}, 1}}"] = ref
    return {"Value": {"attachmentsByRange": by_range, "string": text}, "WFSerializationType": "WFTextTokenString"}


def token_attachment(ref):
    return {"Value": ref, "WFSerializationType": "WFTextTokenAttachment"}


def dict_field(key, value_token):
    return {"WFItemType": 0, "WFKey": token_string(key), "WFValue": value_token}


def dict_value(items):
    return {"Value": {"WFDictionaryFieldValueItems": items}, "WFSerializationType": "WFDictionaryFieldValue"}


def action(ident, params):
    return {"WFWorkflowActionIdentifier": f"is.workflow.actions.{ident}", "WFWorkflowActionParameters": params}


def health_query(out_uuid, sample_type, unit, group_by_day=False, latest_only=False):
    params = {
        "UUID": out_uuid,
        "WFContentItemFilter": {
            "Value": {
                "WFActionParameterFilterPrefix": 1,
                "WFContentPredicateBoundedDate": False,
                "WFActionParameterFilterTemplates": [
                    {
                        "Bounded": True,
                        "Operator": 4,  # is
                        "Property": "Type",
                        "Removable": False,
                        "Values": {"Enumeration": {"Value": sample_type, "WFSerializationType": "WFStringSubstitutableState"}},
                    },
                    {
                        "Bounded": True,
                        "Operator": 1002,  # is today
                        "Property": "Start Date",
                        "Removable": False,
                        "Values": {"Number": "1", "Unit": 16},
                    },
                ],
            },
            "WFSerializationType": "WFContentPredicateTableTemplate",
        },
        "WFContentItemSortProperty": "Start Date",
        "WFContentItemSortOrder": "Latest First",
        "WFContentItemLimitEnabled": latest_only,
        "WFContentItemLimitNumber": 1.0,
        "WFHKSampleFilteringUnit": unit,
        "WFHKSampleFilteringFillMissing": False,
    }
    if group_by_day:
        # Daily statistics — de-duplicates iPhone + Apple Watch samples.
        params["WFHKSampleFilteringGroupBy"] = "Day"
    return action("filter.health.quantity", params)


key_uuid, steps_uuid, energy_uuid, exercise_uuid, weight_uuid, rhr_uuid, resp_uuid, msg_uuid = (uid() for _ in range(8))

actions = [
    action("comment", {"WFCommentActionText": "Oyal Sync — sends today's Apple Health numbers to your Oyal app.\nSet up from Oyal → Settings → Apple Health. Add a Personal Automation (Time of Day or App) to run it daily."}),
    # 1 — your personal sync key
    action("gettext", {"UUID": key_uuid, "WFTextActionText": token_string(KEY)}),
    health_query(steps_uuid, "Steps", "count", group_by_day=True),
    health_query(energy_uuid, "Active Calories", "kcal", group_by_day=True),  # Health's "Active Energy"
    health_query(exercise_uuid, "Exercise Time", "min", group_by_day=True),  # Apple exercise minutes
    health_query(weight_uuid, "Weight", "kg", latest_only=True),
    health_query(rhr_uuid, "Resting Heart Rate", "count/min", latest_only=True),
    action(
        "downloadurl",
        {
            "UUID": resp_uuid,
            "WFURL": f"{ORIGIN}/api/health/ingest",
            "WFHTTPMethod": "POST",
            "ShowHeaders": True,
            "WFHTTPHeaders": dict_value(
                [dict_field("Authorization", token_string(f"Bearer {OBJ}", {7: output_ref(key_uuid, "Text")}))]
            ),
            "WFHTTPBodyType": "JSON",
            "WFJSONValues": dict_value(
                [
                    dict_field("steps", token_string(OBJ, {0: output_ref(steps_uuid, "Health Samples", "Value")})),
                    dict_field("activeKcal", token_string(OBJ, {0: output_ref(energy_uuid, "Health Samples", "Value")})),
                    dict_field("weight", token_string(OBJ, {0: output_ref(weight_uuid, "Health Samples", "Value")})),
                    dict_field("restingHR", token_string(OBJ, {0: output_ref(rhr_uuid, "Health Samples", "Value")})),
                    dict_field("exerciseMin", token_string(OBJ, {0: output_ref(exercise_uuid, "Health Samples", "Value")})),
                    dict_field("weightUnit", token_string("kg")),
                    dict_field("energyUnit", token_string("kcal")),
                    dict_field("source", token_string("shortcut")),
                ]
            ),
        },
    ),
    action(
        "getvalueforkey",
        {
            "UUID": msg_uuid,
            "WFInput": token_attachment(output_ref(resp_uuid, "Contents of URL")),
            "WFDictionaryKey": "message",
            "WFGetDictionaryValueType": "Value",
        },
    ),
    action(
        "notification",
        {
            "WFNotificationActionTitle": "Oyal",
            "WFNotificationActionBody": token_string(OBJ, {0: output_ref(msg_uuid, "Dictionary Value")}),
            "WFNotificationActionSound": False,
        },
    ),
]

shortcut = {
    "WFWorkflowClientVersion": "5037.0.17",
    "WFWorkflowMinimumClientVersion": 900,
    "WFWorkflowMinimumClientVersionString": "900",
    "WFWorkflowIcon": {"WFWorkflowIconStartColor": 4282601983, "WFWorkflowIconGlyphNumber": 59764},
    "WFWorkflowTypes": [],
    "WFWorkflowInputContentItemClasses": ["WFStringContentItem"],
    "WFWorkflowImportQuestions": [],
    "WFWorkflowActions": actions,
}

def sql_str(v: str) -> str:
    return "'" + v.replace("'", "''") + "'"


with tempfile.TemporaryDirectory() as tmp:
    raw = Path(tmp) / "Oyal Sync.shortcut"
    signed = Path(tmp) / "signed.shortcut"
    with open(raw, "wb") as f:
        plistlib.dump(shortcut, f, fmt=plistlib.FMT_BINARY)
    subprocess.run(["shortcuts", "sign", "--mode", "anyone", "--input", str(raw), "--output", str(signed)], check=True)
    data = signed.read_bytes()
    assert data[:4] == b"AEA1", "signing did not produce an AEA file"

    now = int(time.time() * 1000)
    key_hash = base64.b64encode(hashlib.sha256(KEY.encode()).digest()).decode()
    rows = {
        "healthShortcutKey": json.dumps({"hash": key_hash, "createdAt": now}),
        "healthShortcut": json.dumps({"b64": base64.b64encode(data).decode(), "createdAt": now, "origin": ORIGIN}),
    }
    # Keep the previous Shortcut's key valid too, so the installed copy keeps syncing until it's replaced.
    keep_prev = (
        "INSERT INTO meta (k, v, updated_at) SELECT 'healthShortcutKeyPrev', v, unixepoch() FROM meta WHERE k = 'healthShortcutKey' "
        "ON CONFLICT(k) DO UPDATE SET v = excluded.v, updated_at = unixepoch();"
    )
    sql = keep_prev + "\n" + "\n".join(
        f"INSERT INTO meta (k, v, updated_at) VALUES ({sql_str(k)}, {sql_str(v)}, unixepoch()) "
        f"ON CONFLICT(k) DO UPDATE SET v = excluded.v, updated_at = unixepoch();"
        for k, v in rows.items()
    )
    sql_file = Path(tmp) / "shortcut.sql"
    sql_file.write_text(sql)
    subprocess.run(
        ["npx", "wrangler", "d1", "execute", "oyal-db", "--local" if LOCAL else "--remote", f"--file={sql_file}", "--yes"],
        cwd=ROOT,
        check=True,
        stdout=subprocess.DEVNULL,
    )

print(f"Signed personal Shortcut ({len(data)} bytes) for {ORIGIN} → stored in {'local' if LOCAL else 'remote'} D1")
