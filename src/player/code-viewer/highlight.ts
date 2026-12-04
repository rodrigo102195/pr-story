/**
 * Syntax highlighting with highlight.js core and a broad, bundled language set.
 * Bundled into the player at build time: no runtime downloads.
 */
import hljs from "highlight.js/lib/core";
import bash from "highlight.js/lib/languages/bash";
import c from "highlight.js/lib/languages/c";
import clojure from "highlight.js/lib/languages/clojure";
import cmake from "highlight.js/lib/languages/cmake";
import cpp from "highlight.js/lib/languages/cpp";
import csharp from "highlight.js/lib/languages/csharp";
import css from "highlight.js/lib/languages/css";
import dart from "highlight.js/lib/languages/dart";
import diff from "highlight.js/lib/languages/diff";
import dockerfile from "highlight.js/lib/languages/dockerfile";
import elixir from "highlight.js/lib/languages/elixir";
import erlang from "highlight.js/lib/languages/erlang";
import go from "highlight.js/lib/languages/go";
import graphql from "highlight.js/lib/languages/graphql";
import haskell from "highlight.js/lib/languages/haskell";
import ini from "highlight.js/lib/languages/ini";
import java from "highlight.js/lib/languages/java";
import javascript from "highlight.js/lib/languages/javascript";
import json from "highlight.js/lib/languages/json";
import kotlin from "highlight.js/lib/languages/kotlin";
import less from "highlight.js/lib/languages/less";
import lua from "highlight.js/lib/languages/lua";
import makefile from "highlight.js/lib/languages/makefile";
import markdown from "highlight.js/lib/languages/markdown";
import objectivec from "highlight.js/lib/languages/objectivec";
import perl from "highlight.js/lib/languages/perl";
import php from "highlight.js/lib/languages/php";
import plaintext from "highlight.js/lib/languages/plaintext";
import powershell from "highlight.js/lib/languages/powershell";
import properties from "highlight.js/lib/languages/properties";
import protobuf from "highlight.js/lib/languages/protobuf";
import python from "highlight.js/lib/languages/python";
import r from "highlight.js/lib/languages/r";
import ruby from "highlight.js/lib/languages/ruby";
import rust from "highlight.js/lib/languages/rust";
import scala from "highlight.js/lib/languages/scala";
import scss from "highlight.js/lib/languages/scss";
import sql from "highlight.js/lib/languages/sql";
import swift from "highlight.js/lib/languages/swift";
import typescript from "highlight.js/lib/languages/typescript";
import xml from "highlight.js/lib/languages/xml";
import yaml from "highlight.js/lib/languages/yaml";
import { escapeHtml } from "../dom.js";
import { splitHighlightedHtml } from "./split-lines.js";

const LANGUAGES = {
  bash, c, clojure, cmake, cpp, csharp, css, dart, diff, dockerfile, elixir, erlang, go, graphql, haskell, ini, java, javascript,
  json, kotlin, less, lua, makefile, markdown, objectivec, perl, php, plaintext, powershell, properties, protobuf, python, r, ruby,
  rust, scala, scss, sql, swift, typescript, xml, yaml,
};
for (const [name, definition] of Object.entries(LANGUAGES)) hljs.registerLanguage(name, definition);
hljs.configure({ classPrefix: "hl-" });

export function isSupportedLanguage(language: string): boolean {
  return Boolean(hljs.getLanguage(language));
}

/** Highlights a block of lines and returns one HTML fragment per input line. */
export function highlightLines(lines: string[], language: string): string[] {
  if (lines.length === 0) return [];
  const code = lines.join("\n");
  let htmlText: string;
  if (language !== "plaintext" && hljs.getLanguage(language)) {
    try {
      htmlText = hljs.highlight(code, { language, ignoreIllegals: true }).value;
    } catch {
      htmlText = escapeHtml(code);
    }
  } else {
    htmlText = escapeHtml(code);
  }
  const out = splitHighlightedHtml(htmlText);
  // Defensive: keep a 1:1 mapping with the input even if the highlighter changed line structure.
  if (out.length !== lines.length) return lines.map(escapeHtml);
  return out;
}
