"""Refresh the offline crawler networks from public lists. No visitor data is used."""
import ipaddress
import json
from datetime import date
from pathlib import Path
from urllib.request import urlopen

SOURCES = {
    "Google": "https://developers.google.com/static/crawling/ipranges/common-crawlers.json",
    "Bing": "https://www.bing.com/toolbox/bingbot.json",
}


def compact(prefixes):
    networks = [ipaddress.ip_network(p.get("ipv4Prefix") or p["ipv6Prefix"]) for p in prefixes]
    if not networks or any(n.prefixlen < (16 if n.version == 4 else 32) for n in networks):
        raise ValueError("Unexpected crawler prefix list")
    return [str(n) for v in (4, 6) for n in
            ipaddress.collapse_addresses(net for net in networks if net.version == v)]


if __name__ == "__main__":
    data = {"asOf": date.today().isoformat(), "networks": {}}
    for provider, url in SOURCES.items():
        with urlopen(url, timeout=20) as response:
            data["networks"][provider] = compact(json.load(response)["prefixes"])
    out = Path(__file__).resolve().parents[1] / "components/console/crawler-ranges.json"
    out.write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")
