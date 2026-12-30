"""WHAT: Tests cached_fetch in web/serve.py: parallel requests, a failed save, and an unreadable cached copy.
WHY:  Issue #23: on Windows, parallel requests for one file made the save (or the read of the saved copy) fail with
      PermissionError, and the browser got an empty answer. Downloads are faked and the cache is a temp folder, so
      this never contacts Wowhead or touches the dashboard's own cache.

Run:  python tests/py/test-cached-fetch.py    (also run by node tests/run-all.js)
"""

import contextlib
import http.client
import io
import os
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.request

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "web"))
import serve  # noqa: E402  (the path has to be set first)

BODY = os.urandom(300_000)   # big enough that a save takes measurable time, like a real model file
ROUNDS = 100                 # the old code failed in most rounds at 8 threads, so 100 leaves no room for luck
THREADS = 8
passed = failed = 0
downloads = []               # URLs the fake download was asked for (list.append is thread-safe)


def check(name, ok, detail=""):
    """WHAT: Counts and prints one result. WHY: run-all.js reads "FAIL" lines and the final "N passed, M failed"."""
    global passed, failed
    if ok:
        passed += 1
        print("ok   " + name)
    else:
        failed += 1
        print(f"FAIL {name} {detail}")


def fake_urlopen(request, timeout=None):
    """WHAT: Stands in for urllib's urlopen: records the URL and answers BODY."""
    downloads.append(request.full_url)
    return io.BytesIO(BODY)


def temp_files(folder):
    """WHAT: Every leftover .tmp file under folder."""
    return [f for _, _, files in os.walk(folder) for f in files if f.endswith(".tmp")]


def make_expired(local):
    """WHAT: Puts an old saved copy at local. WHY: Expired text files take the replace-an-existing-file path."""
    with open(local, "wb") as f:
        f.write(b"old copy")
    os.utime(local, (1, 1))


def in_parallel(work):
    """WHAT: Runs work(k) in THREADS threads released together; returns the problems they reported or raised."""
    problems = []
    barrier = threading.Barrier(THREADS)

    def go(k):
        barrier.wait()
        # WHAT: Threads start 0.5 ms apart. WHY: Some then read the copy while others save it, the second failure seen.
        time.sleep(k * 0.0005)
        try:
            problem = work(k)
        except Exception as e:  # any error at all is what the browser would see as an empty answer
            problem = repr(e)
        if problem:
            problems.append(problem)

    threads = [threading.Thread(target=go, args=(k,)) for k in range(THREADS)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    return problems


def quietly(work):
    """WHAT: (result or the exception, printed text) of work(). WHY: Failed saves log a line, which is checked too."""
    out = io.StringIO()
    with contextlib.redirect_stdout(out):
        try:
            result = work()
        except Exception as e:
            result = e
    return result, out.getvalue()


def test_parallel(folder, expired):
    """WHAT: Many threads ask for the same file at once, over ROUNDS files. WHY: The failure seen in issue #23."""
    label = "expired" if expired else "uncached"
    problems = []
    downloads.clear()
    for i in range(ROUNDS):
        local = os.path.join(folder, f"{label}{i}.json")
        if expired:
            make_expired(local)
        url = f"http://test/{label}{i}"
        problems += in_parallel(lambda k: None if serve.cached_fetch(url, local, True) == (BODY, None) else "wrong answer")
    check(f"parallel requests for one {label} file all get it", not problems, f"{len(problems)}: {problems[:2]}")
    check(f"one {label} file is downloaded once", len(downloads) == ROUNDS, f"{len(downloads)} for {ROUNDS} files")
    check(f"no .tmp files left ({label})", not temp_files(folder), str(len(temp_files(folder))))


def test_different_files_load_together(folder):
    """WHAT: Two downloads must be in progress at the same time. WHY: One shared lock would load a model's files singly."""
    meet = threading.Barrier(2)

    def slow_urlopen(request, timeout=None):
        meet.wait(timeout=5)  # raises unless the other file's download is running too
        return io.BytesIO(BODY)

    urllib.request.urlopen = slow_urlopen
    results = []

    def go(n):
        try:
            results.append(serve.cached_fetch(f"http://test/pair{n}", os.path.join(folder, f"pair{n}.m2"))[0] == BODY)
        except Exception:
            results.append(False)

    threads = [threading.Thread(target=go, args=(n,)) for n in range(2)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    urllib.request.urlopen = fake_urlopen
    check("different files download at the same time", results == [True, True], str(results))


def test_failed_save(folder):
    """WHAT: The save is refused in three ways. WHY: The download already succeeded, so the page must still get it."""
    real_replace = os.replace

    def refuse(src, dst):
        raise PermissionError(13, "Access is denied")

    os.replace = refuse
    try:
        result, log = quietly(lambda: serve.cached_fetch("http://test/nosave", os.path.join(folder, "nosave.m2")))
    finally:
        os.replace = real_replace
    check("a failed save still returns the content", result == (BODY, None), repr(result)[:120])
    check("a failed save leaves no .tmp file", not temp_files(folder), str(temp_files(folder)))
    check("a failed save is logged", "nosave.m2" in log, repr(log))

    # WHAT: The cache folder can't be created, because a file has its name.
    blocker = os.path.join(folder, "blocker")
    with open(blocker, "wb"):
        pass
    result, _ = quietly(lambda: serve.cached_fetch("http://test/nofolder", os.path.join(blocker, "x.m2")))
    check("a cache folder that can't be made still returns the content", result == (BODY, None), repr(result)[:120])

    # WHAT: The real Windows refusal: another program has the old copy open. WHY: Not only a simulated error.
    if os.name == "nt":
        held = os.path.join(folder, "held.json")
        make_expired(held)
        with open(held, "rb"):
            result, _ = quietly(lambda: serve.cached_fetch("http://test/held", held, True))
        check("a copy held open by another program still returns the content", result == (BODY, None), repr(result)[:120])
        check("a copy held open leaves no .tmp file", not temp_files(folder), str(temp_files(folder)))


def test_unreadable_copy(folder):
    """WHAT: The saved copy can't be opened, then the offline and missing-file answers.
    WHY:  The second failure seen in issue #23, plus the behaviour the fix must not change."""
    local = os.path.join(folder, "locked.m2")
    with open(local, "wb") as f:
        f.write(BODY)

    def locked_open(path, mode="r", *args, **kwargs):
        if path == local and "r" in mode:
            raise PermissionError(13, "Permission denied")
        return open(path, mode, *args, **kwargs)

    def offline(request, timeout=None):
        raise urllib.error.URLError("offline")

    serve.open = locked_open  # shadows the builtin inside serve.py only
    try:
        result, _ = quietly(lambda: serve.cached_fetch("http://test/locked", local))
        check("an unreadable cached copy is downloaded again", result == (BODY, None), repr(result)[:120])
        urllib.request.urlopen = offline
        result, _ = quietly(lambda: serve.cached_fetch("http://test/locked", local))
        check("unreadable and offline answers 502", result == (None, 502), repr(result)[:120])
    finally:
        del serve.open
        urllib.request.urlopen = fake_urlopen

    # WHAT: Existing behaviour the fix must keep: offline uses an expired copy; a 404 is remembered.
    old = os.path.join(folder, "old.json")
    make_expired(old)

    def missing(request, timeout=None):
        downloads.append(request.full_url)
        raise urllib.error.HTTPError(request.full_url, 404, "Not Found", None, None)

    try:
        urllib.request.urlopen = offline
        check("offline uses the expired copy", serve.cached_fetch("http://test/old", old, True) == (b"old copy", None))
        urllib.request.urlopen = missing
        downloads.clear()
        gone = os.path.join(folder, "gone.m2")
        answers = [serve.cached_fetch("http://test/gone", gone) for _ in range(2)]
        check("a missing file is asked for once", answers == [(None, 404)] * 2 and len(downloads) == 1, str(answers))
    finally:
        urllib.request.urlopen = fake_urlopen


def test_routes(folder):
    """WHAT: The real /zam/ and /wmap/ routes under parallel requests, on a free port the system picks.
    WHY:  Port 0 can't collide with the user's running dashboard (8765)."""
    serve.ZAM_CACHE_DIR = os.path.join(folder, "routes")
    server = serve.Server(("127.0.0.1", 0), serve.Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()

    def get(path):
        conn = http.client.HTTPConnection("127.0.0.1", server.server_address[1], timeout=20)
        try:
            conn.request("GET", path)
            r = conn.getresponse()
            return None if r.status == 200 and r.read() == BODY else f"{path}: status {r.status}"
        finally:
            conn.close()

    try:
        for label, path in (("/zam/", "/zam/classicplus/m2/%d.m2"), ("/wmap/", "/wmap/%d.jpg")):
            problems = []
            for i in range(20):
                problems += in_parallel(lambda k: get(path % i))
            check(f"{label} answers parallel requests for one file", not problems, f"{len(problems)}: {problems[:2]}")
    finally:
        server.shutdown()
        server.server_close()
    check("no .tmp files left (routes)", not temp_files(serve.ZAM_CACHE_DIR))


urllib.request.urlopen = fake_urlopen
for test in (lambda d: test_parallel(d, False), lambda d: test_parallel(d, True), test_different_files_load_together,
             test_failed_save, test_unreadable_copy, test_routes):
    # WHAT: A fresh folder per test. WHY: One test's leftovers can't fail (or hide a failure in) the next.
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp_dir:
        test(tmp_dir)
print(f"\n{passed} passed, {failed} failed")
sys.exit(1 if failed else 0)
