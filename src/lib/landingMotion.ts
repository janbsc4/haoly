/** Motion the landing page needs a script for. Without it everything is simply visible, and folds open at once. */
export function initLandingMotion(): void {
  revealOnScroll(document.querySelectorAll<HTMLElement>("[data-reveal]"));
  for (const details of document.querySelectorAll("details")) animateFold(details);
}

const FOLD_TIMING: KeyframeAnimationOptions = { duration: 280, easing: "cubic-bezier(0.4, 0, 0.2, 1)" };

const prefersReducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Hide what starts below the fold and let landing.css bring it in once it scrolls into view. */
function revealOnScroll(elements: Iterable<HTMLElement>): void {
  if (!("IntersectionObserver" in window) || prefersReducedMotion()) return;
  // Read every position before writing, so the page is laid out only once.
  const belowFold = [...elements].filter((element) => element.getBoundingClientRect().top > window.innerHeight);
  const observer = new IntersectionObserver((entries) => {
    entries.filter((entry) => entry.isIntersecting).forEach((entry, order) => {
      const element = entry.target as HTMLElement;
      // Whatever arrives together is dealt one after another, however many columns the screen fits.
      element.style.setProperty("--reveal-order", String(order));
      element.dataset.reveal = "shown";
      observer.unobserve(element);
    });
  }, { rootMargin: "0px 0px -10% 0px" });
  for (const element of belowFold) {
    element.dataset.reveal = "waiting";
    observer.observe(element);
  }
}

const sizeOf = (element: HTMLElement) => ({
  height: `${element.offsetHeight}px`,
  width: `${element.offsetWidth}px`,
  overflow: "hidden",
});

/** Slide a <details> between its folded and unfolded size. CSS alone cannot do this in every browser yet. */
function animateFold(details: HTMLDetailsElement): void {
  let running: Animation | undefined;
  details.querySelector("summary")?.addEventListener("click", (event) => {
    if (typeof details.animate !== "function" || prefersReducedMotion()) return;
    event.preventDefault();
    const opening = !details.open || details.hasAttribute("data-closing");
    // Measured before cancelling, so a second click turns around from wherever the fold is.
    const from = sizeOf(details);
    running?.cancel();
    details.open = false;
    const folded = sizeOf(details);
    // Left open either way: the content has to stay rendered while it folds away.
    details.open = true;
    const unfolded = sizeOf(details);
    // A chat bubble also grows wider; its lines keep their final width so they don't rewrap on the way.
    details.style.setProperty("--unfolded-width", unfolded.width);
    details.toggleAttribute("data-closing", !opening);
    running = details.animate([from, opening ? unfolded : folded], FOLD_TIMING);
    running.onfinish = () => {
      details.open = opening;
      details.removeAttribute("data-closing");
      details.style.removeProperty("--unfolded-width");
    };
  });
}
