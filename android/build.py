#!/usr/bin/env python3
"""Build a signed Android launcher with JDK 17 and Android SDK Build Tools 35."""

import argparse
import os
import re
import shutil
import subprocess
import tempfile
import zipfile
from pathlib import Path
from urllib.parse import urlsplit
from xml.etree import ElementTree as ET

ROOT = Path(__file__).resolve().parent
BUILD = ROOT / "build"


def version_code(version):
    if not re.fullmatch(r"(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)", version):
        raise ValueError("Use a version such as 1.2.3.")
    major, minor, patch = map(int, version.split("."))
    code = major * 1_000_000 + minor * 1000 + patch
    if minor > 999 or patch > 999 or not 1 <= code <= 2_100_000_000:
        raise ValueError("Version is outside the supported Android version-code range.")
    return code


def build(args):
    code = version_code(args.version)
    if not args.sdk:
        raise ValueError("Set ANDROID_HOME or pass --sdk.")
    sdk = Path(args.sdk).resolve()
    tools = sdk / "build-tools/35.0.0"
    platform = sdk / "platforms/android-35/android.jar"
    if not (tools / "aapt2").is_file() or not platform.is_file():
        raise ValueError("Install platforms;android-35 and build-tools;35.0.0 in the SDK.")
    url = args.site_url or (None if args.release else "http://127.0.0.1:8741/")
    target = urlsplit(url or "")
    local = target.scheme == "http" and target.hostname in {"localhost", "127.0.0.1"}
    if not target.hostname or target.username or target.password or target.query or target.fragment or (
        target.scheme != "https" and (args.release or not local)
    ):
        raise ValueError("Pass the live HTTPS website with --site-url. Debug builds also accept HTTP on loopback.")
    if any(c.isspace() or c in "'\"\\" for c in url):
        raise ValueError("Use a plain website URL.")

    BUILD.mkdir(exist_ok=True)
    env = os.environ.copy()
    if args.release:
        needed = ("ANDROID_KEYSTORE", "ANDROID_KEY_ALIAS", "ANDROID_STORE_PASSWORD", "ANDROID_KEY_PASSWORD")
        if any(not env.get(name) for name in needed):
            raise ValueError("Set the four release signing environment variables documented in the README.")
        keystore = Path(env["ANDROID_KEYSTORE"]).resolve()
        alias = env["ANDROID_KEY_ALIAS"]
    else:
        keystore = BUILD / "debug.jks"
        alias = "abendlog-debug"
        env.update(ANDROID_STORE_PASSWORD="android", ANDROID_KEY_PASSWORD="android")
        if not keystore.exists():
            subprocess.run(["keytool", "-genkeypair", "-keystore", str(keystore), "-alias", alias, "-keyalg", "RSA",
                            "-keysize", "2048", "-validity", "10000", "-dname", "CN=AbendLog Local Debug",
                            "-storepass:env", "ANDROID_STORE_PASSWORD", "-keypass:env", "ANDROID_KEY_PASSWORD"], env=env, check=True)
    def run(*cmd):
        subprocess.run([str(s) for s in cmd], env=env, check=True)

    with tempfile.TemporaryDirectory(dir=BUILD) as folder:
        work = Path(folder)
        resources = work / "res"
        shutil.copytree(ROOT / "res", resources)
        (resources / "values").mkdir()
        strings = ET.Element("resources")
        ET.SubElement(strings, "string", name="website", translatable="false").text = url
        ET.ElementTree(strings).write(resources / "values/site.xml", encoding="utf-8")
        compiled = work / "resources.zip"
        apk = work / "resources.apk"
        generated = work / "generated"
        classes = work / "classes"
        classes.mkdir()
        run(tools / "aapt2", "compile", "--dir", resources, "-o", compiled)
        link = [tools / "aapt2", "link", "-o", apk, "-I", platform, "--manifest", ROOT / "AndroidManifest.xml",
                "--java", generated, "--min-sdk-version", "24", "--target-sdk-version", "35",
                "--version-code", code, "--version-name", args.version]
        if not args.release:
            link.extend(["--rename-manifest-package", "me.seblum.abendlog.debug"])
        run(*link, compiled)
        run("javac", "-source", "8", "-target", "8", "-bootclasspath", platform, "-d", classes,
            *sorted(generated.rglob("*.java")), *sorted((ROOT / "src").rglob("*.java")))
        classes_jar = work / "classes.jar"
        run("jar", "cf", classes_jar, "-C", classes, ".")
        run(tools / "d8", "--release", "--min-api", "24", "--lib", platform, "--output", work, classes_jar)
        with zipfile.ZipFile(apk, "a") as archive:
            archive.write(work / "classes.dex", "classes.dex")
        aligned = work / "aligned.apk"
        run(tools / "zipalign", "-f", "4", apk, aligned)
        signed = work / "signed.apk"
        run(tools / "apksigner", "sign", "--ks", keystore, "--ks-key-alias", alias,
            "--ks-pass", "env:ANDROID_STORE_PASSWORD", "--key-pass", "env:ANDROID_KEY_PASSWORD", "--out", signed, aligned)
        run(tools / "apksigner", "verify", "--verbose", signed)
        name = f"AbendLog-{args.version}.apk" if args.release else "AbendLog-debug.apk"
        signed.replace(BUILD / name)
        print(BUILD / name)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--sdk", default=os.environ.get("ANDROID_HOME") or os.environ.get("ANDROID_SDK_ROOT"))
    parser.add_argument("--version", default="0.1.0")
    parser.add_argument("--site-url", default=os.environ.get("ABENDLOG_SITE_URL"))
    parser.add_argument("--release", action="store_true")
    try:
        build(parser.parse_args())
    except ValueError as exc:
        parser.exit(2, str(exc) + "\n")
