# shared/

Cross-module helpers with no business rules of one area (errors, pagination, time, types).
`shared/` must not import from `mods/` (enforced by `npm run boundaries`).
