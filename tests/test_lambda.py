import importlib
import json
import os
import sys
import unittest
from decimal import Decimal
from importlib.util import find_spec
from pathlib import Path
from unittest.mock import patch


@unittest.skipUnless(find_spec("boto3"), "Install boto3 to run the Lambda contract tests.")
class LambdaContractTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        import boto3
        resource = boto3.resource("dynamodb", region_name="eu-central-1", aws_access_key_id="test", aws_secret_access_key="test")
        with patch.dict(os.environ, TABLE_NAME="abendlog-test"), patch.object(boto3, "resource", return_value=resource), \
             patch.object(sys, "path", [str(Path(__file__).resolve().parents[1] / "api"), *sys.path]):
            cls.api = importlib.import_module("handler")

    def event(self, route, **values):
        return {"routeKey": route, "requestContext": {"authorizer": {"jwt": {"claims": {"sub": "owner-id", "token_use": "access"}}}}, **values}

    def test_create_conflict_and_conditional_update(self):
        from botocore.exceptions import ClientError
        entry = {"version": 0, "sport": False, "meat": True, "alcohol": False, "sleepMinutes": 410, "waterBand": 2}
        event = self.event("PUT /entries/{date}", pathParameters={"date": "2026-03-29"}, body=json.dumps({**entry, "userId": "ignored"}))
        with patch.object(self.api.table, "put_item") as put:
            response = self.api.handler(event, None)
            saved = json.loads(response["body"])
            self.assertEqual(saved, {**entry, "date": "2026-03-29", "version": 1})
            put.assert_called_once_with(Item={**saved, "userId": "owner-id"}, ConditionExpression="attribute_not_exists(userId)")
            event["body"] = json.dumps(saved)
            put.side_effect = ClientError({"Error": {"Code": "ConditionalCheckFailedException"}}, "PutItem")
            self.assertEqual(self.api.handler(event, None)["statusCode"], 409)
            self.assertEqual(put.call_args.kwargs["ExpressionAttributeValues"], {":expected": 1})

    def test_range_is_user_scoped_and_follows_dynamodb_pagination(self):
        from boto3.dynamodb.conditions import Key
        event = self.event("GET /entries", queryStringParameters={"from": "2026-03-01", "to": "2026-03-31"})
        cursor = {"userId": "owner-id", "date": "2026-03-02"}
        pages = [{"Items": [{**cursor, "waterBand": Decimal("0"), "meat": False}], "LastEvaluatedKey": cursor}, {"Items": []}]
        with patch.object(self.api.table, "query", side_effect=pages) as query:
            response = self.api.handler(event, None)
            self.assertEqual(json.loads(response["body"])["entries"], [{"date": "2026-03-02", "waterBand": 0, "meat": False}])
            self.assertEqual(query.call_args.kwargs["KeyConditionExpression"], Key("userId").eq("owner-id") & Key("date").between("2026-03-01", "2026-03-31"))
            self.assertEqual(query.call_args.kwargs["ExclusiveStartKey"], cursor)

    def test_invalid_claims_and_dates(self):
        self.assertEqual(self.api.handler({"routeKey": "GET /entries"}, None)["statusCode"], 401)
        event = self.event("GET /entries", queryStringParameters={"from": "2025-02-29", "to": "2025-03-01"})
        self.assertEqual(self.api.handler(event, None)["statusCode"], 400)
        event["requestContext"]["authorizer"]["jwt"]["claims"]["token_use"] = "id"
        self.assertEqual(self.api.handler(event, None)["statusCode"], 401)
