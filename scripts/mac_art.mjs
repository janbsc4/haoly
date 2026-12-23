// The web app's card pictures and pack scenes as standalone SVG files, which
// macOS draws natively. The web app colors them with CSS classes; here each
// class becomes the attributes its rule sets, read from the same stylesheets.
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

const css = (path) => readFileSync(path, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const declarations = (body) =>
  Object.fromEntries([...body.matchAll(/([\w-]+)\s*:\s*([^;]+);/g)].map(([, name, value]) => [name, value.trim()]));

const variables = declarations(css("src/styles/brand.css").match(/:root\s*\{([^}]*)\}/)[1]);
const pictureCss = css("src/styles/global.css");
const packCss = css("src/styles/packs.css");

function resolve(value, own = {}) {
  let result = value;
  while (/^var\(/.test(result)) {
    const name = result.slice(4, -1);
    result = own[name] ?? variables[name];
    if (!result) throw new Error(`Unknown CSS variable ${name}`);
  }
  return result;
}

/** Rules such as `.card-picture .pic-red { fill: … }`, in stylesheet order. */
function classRules(source, pattern) {
  return [...source.matchAll(pattern)].map(([, name, body]) => [name, declarations(body)]);
}

const pictureRules = classRules(pictureCss, /\.card-picture \.(pic-[\w-]+)\s*\{([^}]*)\}/g);
const packRules = classRules(packCss, /^\.(art-[\w-]+)\s*\{([^}]*)\}/gm);

function inlineClasses(markup, rules, own) {
  return markup.replace(/ class="([^"]*)"/g, (_, list) => {
    const classes = new Set(list.split(" "));
    const style = {};
    for (const [name, body] of rules) {
      if (!classes.has(name)) continue;
      classes.delete(name);
      for (const [property, value] of Object.entries(body)) style[property] = resolve(value, own);
    }
    if (classes.size > 0) throw new Error(`No CSS rule for ${[...classes].join(", ")}`);
    return Object.entries(style).map(([property, value]) => ` ${property}="${value}"`).join("");
  });
}

const svg = (viewBox, attributes, content) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}"${attributes}>${content}</svg>`;

export function cardPictureSvg(picture) {
  const { fill, stroke, ...line } = declarations(pictureCss.match(/\.card-picture\s*\{([^}]*)\}/)[1]);
  const attributes = { fill, stroke: resolve(stroke) };
  for (const name of ["stroke-linecap", "stroke-linejoin", "stroke-width"]) attributes[name] = line[name];
  return svg(
    "0 0 80 80",
    Object.entries(attributes).map(([name, value]) => ` ${name}="${value}"`).join(""),
    inlineClasses(renderToStaticMarkup(picture), pictureRules),
  );
}

/** The envelope colors of a pack theme: the defaults, overridden by the theme's rule. */
export function packColors(theme) {
  const own = declarations(packCss.match(/\.booster-pack\s*\{([^}]*)\}/)[1]);
  const themed = packCss.match(new RegExp(`\\.booster-pack\\[data-theme="${theme}"\\]\\s*\\{([^}]*)\\}`));
  Object.assign(own, themed ? declarations(themed[1]) : {});
  return Object.fromEntries(
    ["body", "flap", "deep", "light", "seal", "mark"].map((name) => [name, resolve(own[`--pack-${name}`], own)]),
  );
}

/** The front of the envelope with its scene, without flap, seal or words. */
export function packFrontSvg(scene, theme) {
  const own = Object.fromEntries(Object.entries(packColors(theme)).map(([name, value]) => [`--pack-${name}`, value]));
  // The same two shapes as PackEnvelope.tsx.
  const front = createElement(
    "g",
    null,
    createElement("path", { className: "art-body", d: "M0 30Q66 84 132 30V200H0z" }),
    createElement("g", { transform: "translate(0 80)" }, scene),
  );
  return svg("0 0 132 200", "", inlineClasses(renderToStaticMarkup(front), packRules, own));
}
