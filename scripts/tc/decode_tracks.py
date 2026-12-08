"""Decode free ensemble cyclone track forecasts into one small JSON file for Letan Moris.

Sources (both free, no key):
- ECMWF ensemble tropical cyclone tracks (51 runs), public S3, CC BY 4.0:
  https://ecmwf-static-datasets.s3.amazonaws.com/tropical-cyclone-tracks/
- NOAA GEFS ensemble tracks (31 runs, ATCF text) from NOMADS ens_tracker, when available.

Only storms in the South-West Indian Ocean are kept. No numbers are invented:
a run that does not forecast the storm at a step simply has no point there.
Run by .github/workflows/tc-ensemble.yml; output pushed to the "data" branch.
"""
import json, re, sys, urllib.request, datetime as dt

S3 = "https://ecmwf-static-datasets.s3.amazonaws.com"
NOMADS = "https://nomads.ncep.noaa.gov/pub/data/nccf/com/ens_tracker/prod"
# South-West Indian Ocean box (generous): 0–40°S, 30–100°E
def in_box(lat, lon): return -40 <= lat <= 0 and 30 <= lon <= 100

def get(url, timeout=90):
    req = urllib.request.Request(url, headers={"User-Agent": "letan-moris (free weather app)"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read()

def ok(v): return v is not None and abs(v) < 1e5

# ---------- ECMWF ----------
def latest_ecmwf_key():
    now = dt.datetime.now(dt.timezone.utc).replace(tzinfo=None)
    keys = []
    for m in [now, now - dt.timedelta(days=28)]:
        xml = get(f"{S3}/?list-type=2&prefix=tropical-cyclone-tracks/{m:%Y/%m}/").decode()
        keys += re.findall(r"<Key>([^<]+\.bufr)</Key>", xml)
    # Base time is the first YYYYMMDDTHHMMSSZ in the name; prefer the newest base.
    def base(k):
        m = re.search(r"_(\d{8}T\d{6}Z)_", k)
        return m.group(1) if m else ""
    keys = sorted(set(keys), key=lambda k: (base(k), "360h" in k))
    if not keys: return None, None
    # Prefer the latest 15-day run (00/12 UTC) unless a 6-day run is more than 12 hours newer.
    newest = dt.datetime.strptime(base(keys[-1]), "%Y%m%dT%H%M%SZ")
    long = [k for k in keys if "360h" in k and newest - dt.datetime.strptime(base(k), "%Y%m%dT%H%M%SZ") <= dt.timedelta(hours=12)]
    k = long[-1] if long else keys[-1]
    return k, base(k)

def decode_ecmwf(path, base):
    import eccodes
    t0 = dt.datetime.strptime(base, "%Y%m%dT%H%M%SZ")
    storms = []
    with open(path, "rb") as f:
        while True:
            h = eccodes.codes_bufr_new_from_file(f)
            if h is None: break
            try:
                eccodes.codes_set(h, "unpack", 1)
                sid = str(eccodes.codes_get(h, "stormIdentifier")).strip()
                name = str(eccodes.codes_get(h, "longStormName")).strip()
                if not sid.endswith("S"): continue
                n = eccodes.codes_get(h, "numberOfSubsets")
                members = list(eccodes.codes_get_array(h, "ensembleMemberNumber")) if n > 1 else [1]
                def arr(key):
                    try:
                        v = eccodes.codes_get_array(h, key)
                        return [float(x) for x in v] if len(v) == n else [float(v[0])] * n
                    except Exception:
                        return None
                # Positions come in the order they are listed; the "significance" tells centre (1) from
                # the maximum-wind location (3). Steps follow #k#timePeriod.
                sig = []
                i = 1
                while True:
                    s = arr(f"#{i}#meteorologicalAttributeSignificance")
                    if s is None: break
                    sig.append(int(s[0]) if ok(s[0]) else None); i += 1
                lats, lons, k = [], [], 1
                while True:
                    la, lo = arr(f"#{k}#latitude"), arr(f"#{k}#longitude")
                    if la is None or lo is None: break
                    lats.append(la); lons.append(lo); k += 1
                periods = []
                k = 1
                while True:
                    p = arr(f"#{k}#timePeriod")
                    if p is None: break
                    periods.append(int(p[0])); k += 1
                # Centre positions: significance 1 (storm centre). Expect len == steps (+1 for t=0).
                centre_idx = [j for j, s in enumerate(sig) if s == 1] if sig else list(range(0, len(lats), 2))
                if len(centre_idx) == len(periods) + 1: hours = [0] + periods
                else: hours = periods[: len(centre_idx)]
                press = [arr(f"#{k}#pressureReducedToMeanSeaLevel") for k in range(1, len(hours) + 1)]
                winds = [arr(f"#{k}#windSpeedAt10M") for k in range(1, len(hours) + 1)]
                if len(hours) > len(centre_idx): hours = hours[: len(centre_idx)]
                tracks = []
                for m in range(n):
                    pts = []
                    for s_i, (ci, hh) in enumerate(zip(centre_idx, hours)):
                        if ci >= len(lats): break
                        la, lo = lats[ci][m], lons[ci][m]
                        if not (ok(la) and ok(lo)): continue
                        pr = press[s_i][m] if s_i < len(press) and press[s_i] else None
                        wi = winds[s_i][m] if s_i < len(winds) and winds[s_i] else None
                        pts.append([hh, round(la, 2), round(lo, 2), round(wi * 3.6) if ok(wi) else None, round(pr / 100) if ok(pr) else None])
                    if pts: tracks.append(pts)
                if not tracks or not any(in_box(p[1], p[2]) for t in tracks for p in t): continue
                print(f"ECMWF {sid} {name}: {len(tracks)} runs, steps {hours[:4]}…{hours[-1:]}, sig {sig[:6]}", file=sys.stderr)
                storms.append({"id": sid, "name": name if name and not name.startswith("7") else None, "named": int(re.sub(r"\D", "", sid) or 99) < 70, "tracks": tracks})
            finally:
                eccodes.codes_release(h)
    return {"model": "ECMWF ensemble", "base": t0.strftime("%Y-%m-%dT%H:%MZ"), "storms": storms}

# ---------- GEFS (ATCF text) ----------
def parse_atcf(text):
    by = {}
    for line in text.splitlines():
        c = [x.strip() for x in line.split(",")]
        if len(c) < 9 or c[0] not in ("SH", "SI"): continue  # JTWC South Indian basin
        try:
            num, base, tech, tau = c[1], c[2], c[4], int(c[5])
            la = int(c[6][:-1]) / 10 * (-1 if c[6].endswith("S") else 1)
            lo = int(c[7][:-1]) / 10 * (-1 if c[7].endswith("W") else 1)
            wind = int(c[8]) if c[8] else None
            pres = int(c[9]) if len(c) > 9 and c[9] else None
        except ValueError:
            continue
        if tech in ("AEMN", "AEMI") or not re.match(r"^A[PC]\d\d$", tech): continue
        if not in_box(la, lo): continue
        key = (f"{num}S", base)
        pts = by.setdefault(key, {}).setdefault(tech, {})
        pts[tau] = [tau, la, lo, round(wind * 1.852) if wind else None, pres or None]
    return by

def gefs():
    day = dt.datetime.now(dt.timezone.utc).replace(tzinfo=None)
    for d in [day, day - dt.timedelta(days=1)]:
        for hh in ["18", "12", "06", "00"]:
            base_url = f"{NOMADS}/gefs.{d:%Y%m%d}/{hh}/tctrack/"
            try:
                html = get(base_url).decode()
            except Exception:
                continue
            files = re.findall(r'href="([^"/]+)"', html)
            atcf = [f for f in files if "atcf" in f.lower() and "gen" not in f.lower()]
            print(f"GEFS {d:%Y%m%d} {hh}: {atcf[:5]}", file=sys.stderr)
            text = ""
            for f in atcf:
                try: text += get(base_url + f).decode(errors="ignore") + "\n"
                except Exception: pass
            by = parse_atcf(text)
            if not by:
                print("GEFS sample:", [l for l in text.splitlines() if l.strip()][:3], file=sys.stderr)
                continue
            storms = []
            for (sid, base), techs in by.items():
                tracks = [sorted(p.values()) for p in techs.values() if p]
                storms.append({"id": sid, "name": None, "named": True, "tracks": tracks})
            return {"model": "GEFS ensemble (NOAA)", "base": f"{d:%Y-%m-%d}T{hh}:00Z", "storms": storms}
    return None

out = {"generatedAt": dt.datetime.now(dt.timezone.utc).replace(tzinfo=None).strftime("%Y-%m-%dT%H:%MZ"), "models": []}
try:
    key, base = latest_ecmwf_key()
    if key:
        open("/tmp/ecmwf.bufr", "wb").write(get(f"{S3}/{key}", 180))
        out["models"].append(decode_ecmwf("/tmp/ecmwf.bufr", base))
except Exception as e:
    print("ECMWF failed:", e, file=sys.stderr)
try:
    g = gefs()
    if g: out["models"].append(g)
except Exception as e:
    print("GEFS failed:", e, file=sys.stderr)
json.dump(out, open(sys.argv[1] if len(sys.argv) > 1 else "tc-ensemble.json", "w"), separators=(",", ":"))
print("models:", [(m["model"], m["base"], [(s["id"], s["name"], len(s["tracks"])) for s in m["storms"]]) for m in out["models"]], file=sys.stderr)
