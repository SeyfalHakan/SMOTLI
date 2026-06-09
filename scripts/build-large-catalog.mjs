import { writeFile } from "node:fs/promises";
import { createGunzip } from "node:zlib";
import { createInterface } from "node:readline";
import { Readable } from "node:stream";

const TARGET_TOTAL = 750;
const BASE_COUNTS = { movies: 28, anime: 32, animation: 25, docs: 27 };
const TARGETS = Object.fromEntries(Object.entries(BASE_COUNTS).map(([category, count]) => [category, TARGET_TOTAL - count]));
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

const genreMap = {
  action: "боевик", adult: "взрослое", adventure: "приключения", animation: "мульт", anime: "аниме",
  children: "семья", comedy: "комедия", crime: "криминал", diy: "творчество", drama: "драма",
  ecchi: "романтика", espionage: "шпионы", fantasy: "фэнтези", food: "еда",
  documentary: "док", biography: "биография", family: "семья", "film-noir": "нуар",
  history: "история", horror: "ужасы", legal: "драма", "mahou shoujo": "магия",
  mecha: "меха", medical: "медицина", musical: "музыка", mystery: "детектив",
  nature: "природа", romance: "романтика", "sci-fi": "фантастика", science: "фантастика",
  "science-fiction": "фантастика", "slice of life": "уют", sports: "спорт", thriller: "триллер",
  sport: "спорт", travel: "путешествия", war: "история", western: "вестерн", music: "музыка",
  supernatural: "мистика", psychological: "триллер", slice: "уют"
};

const fallbackTags = {
  movies: ["драма", "триллер", "комедия", "фантастика", "криминал", "романтика", "история", "боевик"],
  anime: ["фэнтези", "боевик", "драма", "комедия", "романтика", "приключения", "мистика", "спорт"],
  animation: ["семья", "приключения", "комедия", "фэнтези", "уют", "музыка", "сказка", "драма"],
  docs: ["драма", "криминал", "комедия", "триллер", "фантастика", "детектив", "приключения", "романтика"]
};

const palettes = [
  ["#ff4fab", "#60a5fa", "#111827"], ["#f97316", "#facc15", "#111827"],
  ["#22c55e", "#38bdf8", "#0f172a"], ["#a855f7", "#f472b6", "#111827"],
  ["#94a3b8", "#ef4444", "#020617"], ["#f8fafc", "#2563eb", "#111827"],
  ["#14b8a6", "#f59e0b", "#0f172a"], ["#fb7185", "#a3e635", "#111827"]
];

function hash(text){
  let value = 0;
  for(const char of String(text)) value = ((value << 5) - value + char.charCodeAt(0)) | 0;
  return Math.abs(value);
}

function slug(text){
  return String(text || "title").toLowerCase().normalize("NFKD").replace(/[^\w\s-]/g, "").trim().replace(/[\s_-]+/g, "-").slice(0, 70) || "title";
}

function stripHtml(text){
  return String(text || "").replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim();
}

function pickTags(category, raw=[]){
  const base = category === "movies" ? "кино" : category === "anime" ? "аниме" : category === "animation" ? "мульт" : "сериал";
  const mapped = raw.map(item => genreMap[String(item).toLowerCase()] || String(item).toLowerCase()).filter(Boolean);
  const backup = fallbackTags[category];
  const chosen = [...new Set([base, ...mapped, backup[hash(mapped.join("") || base) % backup.length], backup[(hash(base + mapped.length) + 3) % backup.length]])];
  return chosen.slice(0, 4);
}

function descriptionFor(title, category, tags, sourceDescription){
  if(sourceDescription && /[А-Яа-яЁё]/.test(sourceDescription) && sourceDescription.length > 40) return sourceDescription.slice(0, 210);
  const label = category === "movies" ? "фильм" : category === "anime" ? "аниме" : category === "animation" ? "мультфильм" : "сериал";
  const mood = tags.filter(tag => !["кино", "аниме", "мульт", "сериал"].includes(tag)).slice(0, 2).join(" и ") || "вечерний выбор";
  return `${title} — ${label} для подбора, если хочется настроения: ${mood}. Карточка добавлена в большой каталог SMOTLI.`;
}

function normalizeItem({id, title, original, category, description, tags, cover, scoreBase, source}){
  const safeTitle = title || original || id;
  const safeTags = pickTags(category, tags);
  const short = descriptionFor(safeTitle, category, safeTags, description);
  return {
    id,
    title: safeTitle,
    original: original || safeTitle,
    category,
    description: short,
    longDescription: short,
    tags: safeTags,
    palette: palettes[hash(id) % palettes.length],
    scoreBase: Math.max(64, Math.min(96, Math.round(scoreBase || 74))),
    cover: cover || null,
    coverSources: cover ? [cover] : [],
    source
  };
}

async function fetchJson(url, options={}){
  for(let attempt = 0; attempt < 5; attempt++){
    const response = await fetch(url, {headers: {"user-agent": "SMOTLI catalog builder"}, ...options});
    if(response.status === 429){
      await sleep(1800 + attempt * 1400);
      continue;
    }
    if(!response.ok) throw new Error(`${response.status} ${url}`);
    return response.json();
  }
  throw new Error(`429 ${url}`);
}

async function fetchJsonFast(url, options={}){
  let lastError;
  for(let attempt = 0; attempt < 5; attempt++){
    try {
      const response = await fetch(url, {headers: {"user-agent": "SMOTLI catalog builder"}, ...options});
      if(response.status === 429 || response.status === 503){
        await sleep(2200 + attempt * 1600);
        continue;
      }
      if(!response.ok) throw new Error(`${response.status} ${url}`);
      return response.json();
    } catch(error) {
      lastError = error;
      await sleep(1800 + attempt * 1400);
    }
  }
  throw lastError;
}

async function buildSeries(){
  const items = [];
  for(let page = 0; items.length < TARGETS.docs && page < 40; page++){
    const shows = await fetchJson(`https://api.tvmaze.com/shows?page=${page}`);
    for(const show of shows){
      if(items.length >= TARGETS.docs) break;
      if(!show?.id || !show.name) continue;
      items.push(normalizeItem({
        id: `tvmaze-${show.id}`,
        title: show.name,
        original: show.name,
        category: "docs",
        description: stripHtml(show.summary),
        tags: show.genres || [],
        cover: show.image?.original || show.image?.medium || null,
        scoreBase: show.rating?.average ? show.rating.average * 10 : 72 + (hash(show.name) % 15),
        source: "tvmaze"
      }));
    }
  }
  return items;
}

async function buildAnime(){
  const items = [];
  const query = `
    query ($page: Int) {
      Page(page: $page, perPage: 50) {
        media(type: ANIME, sort: SCORE_DESC) {
          id
          title { romaji english native }
          description(asHtml: false)
          coverImage { extraLarge large }
          averageScore
          genres
        }
      }
    }
  `;
  for(let page = 1; items.length < TARGETS.anime && page <= 16; page++){
    const data = await fetchJsonFast("https://graphql.anilist.co", {
      method: "POST",
      headers: {"content-type": "application/json", "user-agent": "SMOTLI catalog builder"},
      body: JSON.stringify({query, variables: {page}})
    });
    for(const anime of data.data?.Page?.media || []){
      if(items.length >= TARGETS.anime) break;
      if(!anime?.id || !(anime.title?.english || anime.title?.romaji)) continue;
      items.push(normalizeItem({
        id: `anilist-${anime.id}`,
        title: anime.title.english || anime.title.romaji,
        original: anime.title.romaji || anime.title.english,
        category: "anime",
        description: stripHtml(anime.description),
        tags: anime.genres || [],
        cover: anime.coverImage?.extraLarge || anime.coverImage?.large || null,
        scoreBase: anime.averageScore || 72 + (hash(anime.title.romaji) % 16),
        source: "anilist"
      }));
    }
    await sleep(280);
  }
  return items;
}

async function wikidataQuery(query){
  const url = `https://query.wikidata.org/sparql?format=json&query=${encodeURIComponent(query)}`;
  const data = await fetchJsonFast(url);
  return data.results.bindings;
}

async function buildWikidata(category, qid, limit){
  const query = `
    SELECT ?item ?itemLabel ?itemDescription ?image ?sitelinks ?date WHERE {
      ?item wdt:P31/wdt:P279* wd:${qid};
            wikibase:sitelinks ?sitelinks.
      OPTIONAL { ?item wdt:P18 ?image. }
      OPTIONAL { ?item wdt:P577 ?date. }
      SERVICE wikibase:label { bd:serviceParam wikibase:language "ru,en". }
    }
    ORDER BY DESC(?sitelinks)
    LIMIT ${Math.ceil(limit * 1.25)}
  `;
  const rows = await wikidataQuery(query);
  const items = [];
  const seen = new Set();
  for(const row of rows){
    if(items.length >= limit) break;
    const entityId = row.item?.value?.split("/").pop();
    const title = row.itemLabel?.value;
    if(!entityId || !title || seen.has(title)) continue;
    seen.add(title);
    items.push(normalizeItem({
      id: `wd-${entityId.toLowerCase()}`,
      title,
      original: title,
      category,
      description: row.itemDescription?.value || "",
      tags: [],
      cover: row.image?.value || null,
      scoreBase: 70 + Math.min(24, Math.log10(Number(row.sitelinks?.value || 1) + 1) * 12),
      source: "wikidata"
    }));
  }
  return items;
}

function imdbGenres(raw){
  return String(raw || "").split(",").filter(genre => genre && genre !== "\\N");
}

async function buildImdbMoviesAndAnimation(){
  const controller = new AbortController();
  const response = await fetch("https://datasets.imdbws.com/title.basics.tsv.gz", {signal: controller.signal});
  if(!response.ok) throw new Error(`IMDb basics ${response.status}`);
  const source = Readable.fromWeb(response.body);
  source.on("error", () => {});
  const input = source.pipe(createGunzip());
  input.on("error", () => {});
  const rl = createInterface({input, crlfDelay: Infinity});
  const movies = [], animation = [];
  let header = null;
  for await (const line of rl){
    if(!header){
      header = line.split("\t");
      continue;
    }
    const row = Object.fromEntries(line.split("\t").map((value, index) => [header[index], value]));
    if(row.titleType !== "movie" || row.isAdult !== "0" || !row.primaryTitle || row.primaryTitle === "\\N") continue;
    const genres = imdbGenres(row.genres);
    const year = Number(row.startYear);
    if(year && year < 1950) continue;
    const isAnimation = genres.includes("Animation");
    if(isAnimation && animation.length < TARGETS.animation){
      animation.push(normalizeItem({
        id: `imdb-${row.tconst}`,
        title: row.primaryTitle,
        original: row.originalTitle || row.primaryTitle,
        category: "animation",
        tags: genres,
        scoreBase: 70 + (hash(row.tconst) % 20),
        source: "imdb"
      }));
    } else if(!isAnimation && movies.length < TARGETS.movies){
      movies.push(normalizeItem({
        id: `imdb-${row.tconst}`,
        title: row.primaryTitle,
        original: row.originalTitle || row.primaryTitle,
        category: "movies",
        tags: genres,
        scoreBase: 68 + (hash(row.tconst) % 22),
        source: "imdb"
      }));
    }
    if(movies.length >= TARGETS.movies && animation.length >= TARGETS.animation){
      rl.close();
      controller.abort();
      break;
    }
  }
  return {movies, animation};
}

console.log("series...");
const series = await buildSeries();
console.log("anime...");
const anime = await buildAnime();
console.log("imdb movies and animation...");
const imdb = await buildImdbMoviesAndAnimation();
const movies = imdb.movies;
const animation = imdb.animation;

const all = [...movies, ...anime, ...animation, ...series];
const seenIds = new Set();
const deduped = all.filter(item => !seenIds.has(item.id) && seenIds.add(item.id));
const counts = deduped.reduce((acc, item) => ((acc[item.category] = (acc[item.category] || 0) + 1), acc), {});
await writeFile(
  new URL("../catalog-large.js", import.meta.url),
  `window.SMOTLI_EXTRA_TITLES = ${JSON.stringify(deduped, null, 2)};\n`,
  "utf8"
);
console.log(JSON.stringify({extra: deduped.length, counts, totalWithBase: deduped.length + Object.values(BASE_COUNTS).reduce((a,b)=>a+b,0)}, null, 2));
