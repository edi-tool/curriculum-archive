export interface Section { c: string; t: string; d: number; n?: string; p?: string; s?: string; g?: string; k?: string[]; kc?: string; r?: string[]; u?: number; note?: string; h?: 1; tb?: { x: string; r?: number; c?: number; h?: true }[][] }
export interface Edition {
  id: string; uri: string; course: string; school: string; school_short: string; name: string; date: string; start: string | null;
  group: string; gazette: string | null; urls: string[]; erid_ids: string[]; ndl: string | null; has_text: boolean; sections: number;
  coded: boolean; abridged: boolean; source: string | null; major: boolean;
  erid_format?: "html" | "text";
  subjects: { slug: string; name: string; count: number }[];
}
/** [PDFのページ, 種類（h見出し t文 q指導要領の引用 x省いた図表）, 見出しの段, 文, 引用元の「教科#コード」] */
export type Block = [page: number, kind: "h" | "t" | "q" | "x", level: number, text: string, source?: string];
export interface Commentary { id: string; school: string; name: string; edition: string; subjects: string[]; url: string; parts: string[] | null; formula: boolean | null; retrieved_on: string; chars: number; linked: number; sections: { n: number; h: string[]; p: number }[] }
/** 文部科学省の英訳（仮訳）へのリンク。subject が null のものは、版の全体か前文にあたる。 */
export interface Translation { edition: string; subject: string | null; title: string; url: string; found_at: string | null }
export interface Doc {
  id: string; title: string; year: number | null; year_note: string; date: string | null; group: string | null; schools: string[];
  category: string; type: string; format: string; url: string; found_at: string | null; access: string; publication: string;
  rights_basis: string; terms_url: string; missing: string; checked_on: string; erid_id: string | null; edition: string | null;
  gazette: string | null; ndl: string | null; origin: string;
}
export interface Group { id: string; label: string; from: number; to: number; note: string }
export interface Counts { same: number; similar: number; added: number; removed: number }
export interface Pair { id: string; from: string; to: string; school: string; subjects: { slug: string; name: string; old_name: string | null; left: string | null; right: string | null; n: Counts }[] }
export interface Source { id: string; dataset: string; homepage: string; repository: string; commit: string; file: string; url: string; dataset_version: string; license: string; sha256: string; description: string; retrieved_on: string }
export interface Next { title: string; number: string; date: string; pages: number; url: string; summary_url: string; themes: { title: string; lead: string; items: { word: string; page: number }[] }[]; subjects: { word: string; page: number }[] }
export interface Meta {
  stats: Record<string, number>; known_source: { title: string; publisher: string; url: string; updated: string }; groups: Group[]; schools: string[]; categories: string[];
  search: { course: string; school: string; short: string; group: string; count: number }[];
  sources: Source[]; notes: { group: string; text: string; source: { title: string; url: string } }[];
  code_tables: { url: string; checked_on: string; tables: { school: string; notice: string; version: string; published: string; used: string; compared?: string }[] };
}
export type CoverageCell = { group: string; school: string; category: string; count: number; state: string; note?: string; source?: { title: string; url: string } };
