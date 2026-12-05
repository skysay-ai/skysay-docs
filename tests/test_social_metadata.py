from __future__ import annotations

import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
LAYOUT = ROOT / "src" / "app" / "layout.jsx"
DOCS_SOCIAL = ROOT / "src" / "lib" / "docs-social-card.js"


class DocsSocialMetadataContractTest(unittest.TestCase):
    def test_root_layout_ships_open_sky_social_card_and_icons(self) -> None:
        source = LAYOUT.read_text(encoding="utf-8")
        helper = DOCS_SOCIAL.read_text(encoding="utf-8")
        self.assertNotIn(
            "/brand/preview/",
            source,
            "docs metadata must not point share cards at the removed /brand/preview/ screenshot",
        )
        self.assertIn("FALLBACK_SITE_SOCIAL_CARD", source)
        self.assertIn("/brand/social/skysay-og.png?v=", helper)
        self.assertIn("DOCS_OG_WIDTH = 1200", helper)
        self.assertIn("DOCS_OG_HEIGHT = 630", helper)
        self.assertRegex(helper, r'alt:\s*"[^"]{10,}"')
        self.assertIn('siteName: "Skysay"', source)
        self.assertIn('url: "/favicon.svg"', source)
        self.assertIn('themeColor: "#1F6BD6"', source)
        self.assertNotRegex(source, re.compile(r"#061A4A", re.IGNORECASE))
        self.assertNotRegex(source, re.compile(r"#0A0A13", re.IGNORECASE))

    def test_no_route_overrides_open_graph_without_images(self) -> None:
        for path in sorted((ROOT / "src" / "app").rglob("*.jsx")):
            source = path.read_text(encoding="utf-8")
            if re.search(r"\bopenGraph\s*:\s*\{", source):
                self.assertIn(
                    "images:",
                    source,
                    f"{path.relative_to(ROOT)} overrides openGraph without declaring images",
                )
            if re.search(r"\btwitter\s*:\s*\{", source):
                self.assertIn(
                    "images:",
                    source,
                    f"{path.relative_to(ROOT)} overrides twitter without declaring images",
                )


if __name__ == "__main__":
    unittest.main()
