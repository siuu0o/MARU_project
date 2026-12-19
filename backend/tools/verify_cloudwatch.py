"""Check that CloudWatch Logs actually received MARU logs from this instance (M15).

Run on EC2 with the instance role:  python verify_cloudwatch.py [--instance-id i-...] [--max-age-min 15]
For each log group in infra/cloudwatch/amazon-cloudwatch-agent.json it reports whether the
{instance_id} stream exists and how old its last event is. AWS permission errors are reported by
error code (e.g. AccessDeniedException) and count as "not verified", never as success.
Prints JSON only: group names, stream presence, timestamps, error codes. No log content.
"""
from __future__ import annotations

import argparse
import json
import sys
import time
from pathlib import Path
from urllib.request import Request, urlopen

CONFIG = Path(__file__).resolve().parents[2] / "infra/cloudwatch/amazon-cloudwatch-agent.json"


def instance_id() -> str:
    token = urlopen(Request("http://169.254.169.254/latest/api/token", method="PUT",
                            headers={"X-aws-ec2-metadata-token-ttl-seconds": "60"}), timeout=2).read().decode()
    return urlopen(Request("http://169.254.169.254/latest/meta-data/instance-id",
                           headers={"X-aws-ec2-metadata-token": token}), timeout=2).read().decode()


def log_groups(config_path: Path = CONFIG) -> list[str]:
    config = json.loads(config_path.read_text())
    return [item["log_group_name"] for item in config["logs"]["logs_collected"]["files"]["collect_list"]]


def check(client, groups: list[str], stream: str, max_age_min: float, now_ms: int | None = None) -> dict:
    from botocore.exceptions import ClientError
    now_ms = now_ms or int(time.time() * 1000)
    results = {}
    for group in groups:
        try:
            found = client.describe_log_streams(logGroupName=group, logStreamNamePrefix=stream, limit=5)["logStreams"]
            match = next((s for s in found if s["logStreamName"] == stream), None)
            last = match.get("lastEventTimestamp") if match else None
            age = round((now_ms - last) / 60000, 2) if last else None
            results[group] = {"streamExists": bool(match), "lastEventAgeMin": age,
                              "recent": age is not None and age <= max_age_min}
        except ClientError as exc:
            results[group] = {"error": exc.response.get("Error", {}).get("Code", "unknown"), "recent": False}
    return {"stream": stream, "groups": results, "verified": all(r["recent"] for r in results.values())}


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--instance-id"); parser.add_argument("--region", default="us-east-1")
    parser.add_argument("--max-age-min", type=float, default=15)
    args = parser.parse_args(argv)
    import boto3
    report = check(boto3.client("logs", region_name=args.region), log_groups(), args.instance_id or instance_id(),
                   args.max_age_min)
    print(json.dumps(report, indent=1))
    return 0 if report["verified"] else 1


if __name__ == "__main__":
    sys.exit(main())
