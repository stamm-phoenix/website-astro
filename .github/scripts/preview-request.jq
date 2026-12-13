# Only single-line, bounded values from the untrusted PR run may enter GITHUB_OUTPUT.
select(length == 1) | .[0] |
select(.pr | test("\\A[1-9][0-9]{0,5}\\z")) |
select((.mode == "close" and .artifact == "" and .playwright == "") or
       (.mode == "preview" and (.artifact | test("\\Acontainer-preview-[1-9][0-9]*\\z")) and
        (.playwright == "" or (.playwright | test("\\Ahttps://website-astro-playwright-api---pr-[1-9][0-9]*\\.proudfield-37525178\\.germanywestcentral\\.azurecontainerapps\\.io\\z"))))) |
"number=\(.pr)","mode=\(.mode)","artifact=\(.artifact)","playwright=\(.playwright)"
