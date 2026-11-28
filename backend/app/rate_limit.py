"""Login failure rate limit (ADR-0004).

Sliding window over *failed* logins, keyed separately by account (normalized email) and by client IP.
In-memory: the API runs a single Uvicorn worker by design, so one process sees every attempt.
Counters reset on restart (accepted limitation). Memory is bounded by evicting the least recently
touched keys.
"""
from __future__ import annotations

import time
from collections import OrderedDict, deque
from math import ceil
from threading import Lock
from typing import Callable

WINDOW_SEC = 15 * 60
MAX_FAILURES_PER_ACCOUNT = 5
MAX_FAILURES_PER_IP = 20
MAX_TRACKED_KEYS = 10_000


class LoginRateLimiter:
    def __init__(self, clock: Callable[[], float] = time.monotonic, window_sec: float = WINDOW_SEC,
                 per_account: int = MAX_FAILURES_PER_ACCOUNT, per_ip: int = MAX_FAILURES_PER_IP,
                 max_keys: int = MAX_TRACKED_KEYS):
        self.clock, self.window, self.max_keys = clock, window_sec, max_keys
        self.limits = {"account": per_account, "ip": per_ip}
        self.failures: OrderedDict[tuple[str, str], deque[float]] = OrderedDict()
        self.lock = Lock()

    def _recent(self, key: tuple[str, str], now: float) -> deque[float]:
        times = self.failures.get(key)
        if times is None:
            return deque()
        while times and times[0] <= now - self.window:
            times.popleft()
        if not times:
            self.failures.pop(key, None)
        return times

    def retry_after(self, account: str, ip: str) -> int:
        """Seconds until a login may be attempted again; 0 when allowed."""
        now = self.clock()
        wait = 0.0
        with self.lock:
            for key in (("account", account), ("ip", ip)):
                times = self._recent(key, now)
                if len(times) >= self.limits[key[0]]:
                    # Allowed again once enough old failures leave the window.
                    oldest_needed = times[len(times) - self.limits[key[0]]]
                    wait = max(wait, oldest_needed + self.window - now)
        return max(1, ceil(wait)) if wait > 0 else 0

    def record_failure(self, account: str, ip: str) -> None:
        now = self.clock()
        with self.lock:
            for key in (("account", account), ("ip", ip)):
                self._recent(key, now)
                self.failures.setdefault(key, deque()).append(now)
                self.failures.move_to_end(key)
            while len(self.failures) > self.max_keys:
                self.failures.popitem(last=False)

    def record_success(self, account: str) -> None:
        with self.lock:
            self.failures.pop(("account", account), None)

    def reset(self) -> None:
        with self.lock:
            self.failures.clear()


login_limiter = LoginRateLimiter()
