// Tells the reader that ?analytics=off or ?analytics=on worked. The script in
// the head (head/visit_exclusion.html) decides and leaves the result in
// window.__pochiVisit; without a request in the URL there is nothing to say.
(function () {
  const visit = window.__pochiVisit;
  const notice = document.querySelector("[data-pochi-visit-notice]");
  if (!visit || !visit.notice || !notice) return;

  const text = notice.querySelector("[role='status']");
  // Shown first, then filled: a live region reads out what changes in it
  notice.hidden = false;
  text.textContent = text.dataset[visit.notice] || "";
  notice.querySelector("button").addEventListener("click", () => {
    notice.hidden = true;
  });
})();
