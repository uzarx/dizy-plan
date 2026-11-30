# dizyCAD product roadmap

## 0.2 — online foundation

Browser-only DWG import, DXF editing/export, project JSON, notes/task ZIP, local autosave, IFC viewer. Vercel static hosting; GitHub source. Current implementation is an early 2D editor and read-only IFC viewer, not full AutoCAD parity.

## Next — reliable drawing tools

Multi-selection, object snaps (endpoint/midpoint/intersection), line/polyline/circle/arc, persistent dimensions, trim/extend/offset, copy/mirror/array, block editing. Establish geometry and file-fidelity regression fixtures before adding tools. Evaluate a supported commercial DWG SDK for production-grade import/export; preserve a converter interface so it can replace the experimental LibreDWG adapter.

## Projects and teams

Supabase Auth, per-user/project access, private object storage, RLS, immutable revisions, restore and explicit sharing. Add account and synchronization UI only once persistence is available. Current browser autosave is not cloud storage. Keep geometry parsing in workers and move optional heavy jobs to a separate queue-backed service.

## CAD depth

Layouts, viewports, plotting to scale, external references, richer dimensions, parametric constraints, 3D editing and BIM authoring. Introduce these in tested milestones; IFC viewing does not imply RVT authoring. Document compatibility by DWG version and entity type.
