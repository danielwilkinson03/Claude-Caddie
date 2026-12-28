export interface Doc {
  collection: string;
  id: string;
  json: string;
}

export interface Changes {
  puts: Doc[];
  deletes: { collection: string; id: string }[];
}

/** Where documents live. `apply` is all-or-nothing and resolves only once the data is on disk. */
export interface Backend {
  loadAll(): Promise<Doc[]>;
  apply(changes: Changes): Promise<void>;
}
