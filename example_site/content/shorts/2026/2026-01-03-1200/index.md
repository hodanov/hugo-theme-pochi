---
publishDate: "2026-01-03T12:00:00+09:00"
draft: false
---

Handy one-liner for listing the largest files:

```sh
du -ah . | sort -rh | head -n 5
```
