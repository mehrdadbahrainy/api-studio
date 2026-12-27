# Sidebar scroll restoration: WebView2 regression

> **Historical record.** Dates, proposed work, pending gates and failures below describe the named checkpoint, not the current stable release. See the [documentation index](README.md) and [v0.4.1 release evidence](v0.4.1-tls-verification.md). Original outcomes are preserved.


Commit 62: Chromium lifecycle 600/600 cycles, 30 same-state samples, zero detached roots and DOM/listener/document growth. Installed Windows reached 2,000-request import and reload, but warmup failed exact scroll restoration (1800 -> 1784 px). No measured native sidebar cycles completed. Prior 1,300 native cycles passed.

Hypothesis: Chromium scroll anchoring adjusts the explicit offset as transient width changes reflow navigation above the viewport. This is consistent with the 150ms grid transition and observed 16px displacement, but not proven. The candidate sets overflow-anchor:none only on .sidebar-scroll; preserves the existing transition, view lifecycle, focus and explicit restoration. It does not change editor/response scroll behavior. Ordinary browser scroll anchoring within navigation is now disabled, a deliberate tradeoff; verify filter/collection changes and manual scrolling. If this fails, inspect stage telemetry before changing restoration scheduling; do not relax exact offset assertion.

Warmup telemetry records geometry before click, DOM ready, two rAF and transition settlement for up to 16 operations. Measured windows unchanged. New E2E covers 228/480 widths, normal/reduced motion, exact offset, focus and manual scroll. The same-run A/B baseline now restores old SCSS alongside old TS/HTML, so the baseline does not accidentally use the candidate CSS. Native result remains pending until CI confirms 200/200 cycles. No release authorization.
