import type {
  RecordRef,
  RecordType,
  TimelineEntry,
  TimelineMetaValue,
} from '../../../core/ports.js';

interface StoredEntry {
  _id: unknown;
  at: Date;
  kind: string;
  actorId?: unknown;
  actorName: string;
  subject: { type: string; id: unknown };
  refs: Array<{ type: string; id: unknown; title: string }>;
  summary: string;
  meta?: unknown;
}

const refOf = (ref: { type: string; id: unknown; title: string }): RecordRef => ({
  type: ref.type as RecordType,
  id: String(ref.id),
  title: ref.title,
});

/** A stored document (lean or toObject) as the port's TimelineEntry. */
export function toEntry(doc: StoredEntry): TimelineEntry {
  const refs = doc.refs.map(refOf);
  const subjectKey = `${doc.subject.type}:${String(doc.subject.id)}`;
  const subject = refs.find((ref) => `${ref.type}:${ref.id}` === subjectKey) ?? {
    type: doc.subject.type as RecordType,
    id: String(doc.subject.id),
    title: '',
  };
  return {
    id: String(doc._id),
    at: doc.at,
    kind: doc.kind,
    actorId: doc.actorId == null ? null : String(doc.actorId),
    actorName: doc.actorName,
    subject,
    refs,
    summary: doc.summary,
    meta: (doc.meta ?? {}) as Record<string, TimelineMetaValue>,
  };
}
