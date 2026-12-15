"""API Gateway HTTP API v2 entry point. The authorizer validates the access token."""

import base64
import json
import os
from decimal import Decimal

import boto3
from boto3.dynamodb.conditions import Key
from botocore.exceptions import ClientError

from model import Problem, check_entry, conflict, date_range, read_json


table = boto3.resource("dynamodb").Table(os.environ["TABLE_NAME"])


def list_entries(user, query):
    start, end = date_range(query)
    options = {
        "KeyConditionExpression": Key("userId").eq(user) & Key("date").between(start, end),
        "ConsistentRead": True,
    }
    entries = []
    while True:
        page = table.query(**options)
        for item in page["Items"]:
            entries.append({k: int(v) if isinstance(v, Decimal) else v for k, v in item.items() if k != "userId"})
        if "LastEvaluatedKey" not in page:
            return {"entries": entries}
        options["ExclusiveStartKey"] = page["LastEvaluatedKey"]


def save_entry(user, day, raw):
    entry = check_entry(day, read_json(raw))
    expected = entry["version"]
    entry["version"] += 1
    condition = {"ConditionExpression": "attribute_not_exists(userId)"}
    if expected:
        condition = {
            "ConditionExpression": "#v = :expected",
            "ExpressionAttributeNames": {"#v": "version"},
            "ExpressionAttributeValues": {":expected": expected},
        }
    try:
        table.put_item(Item={**entry, "userId": user}, **condition)
    except ClientError as exc:
        if exc.response["Error"]["Code"] == "ConditionalCheckFailedException":
            raise conflict() from exc
        raise
    return entry


def handler(event, context):
    claims = event.get("requestContext", {}).get("authorizer", {}).get("jwt", {}).get("claims", {})
    try:
        user = claims.get("sub")
        if not user or claims.get("token_use") != "access":
            raise Problem(401, "Please sign in.")
        if event.get("routeKey") == "GET /entries":
            data = list_entries(user, event.get("queryStringParameters") or {})
        elif event.get("routeKey") == "PUT /entries/{date}":
            raw = event.get("body") or ""
            if event.get("isBase64Encoded"):
                raw = base64.b64decode(raw)
            data = save_entry(user, (event.get("pathParameters") or {}).get("date"), raw)
        else:
            raise Problem(404, "Unknown route.")
        status = 200
    except Problem as exc:
        status, data = exc.status, {"error": str(exc)}
    return {"statusCode": status, "headers": {"content-type": "application/json", "cache-control": "no-store"}, "body": json.dumps(data)}
