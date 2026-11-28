import L from "leaflet";

// leaflet.markercluster and leaflet.heat predate ES modules and extend a global `L`.
// Import this module before them (imports run in order) so they find Leaflet.
(globalThis as { L?: typeof L }).L = L;

export default L;
