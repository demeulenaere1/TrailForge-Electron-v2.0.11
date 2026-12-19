# TrailForge 2.1.0

Built directly from the supplied TrailForge 2.0.10 source.

## Multi-day Trips
Create a named group in the Route Library, then add existing saved projects as days—no route copies are created. Open the group to see the combined map, mileage, ascent, descent, elevation profile, and POIs from every day. Reorder days, add or remove projects, and open any day to edit its route independently. Removing a day or deleting a group does not delete the saved project.

## Overpass-first POI discovery
TrailForge now tries four Overpass mirrors in order:
- overpass.kumi.systems
- overpass-api.de
- lz4.overpass-api.de
- z.overpass-api.de

The Overpass query explicitly requests named natural water, any named water type, natural lake, mountain passes, peaks, campsites, and names containing Pass, Saddle, Gap, Col, Lake, Pond, Reservoir, Peak, Summit, or Mountain. It searches both a widened route-area box and route-sample circles.

## Nominatim fallback
Nominatim is used only when every Overpass mirror fails or Overpass returns no named features. Fallback terms remain Pass, Saddle, Gap, Col, Lake, Pond, Reservoir, Peak, Summit, Mountain, and Campground.

## Configurable thresholds
Existing acceptance distances remain unchanged and configurable. Overpass corridor radius, sample spacing, timeout, mirrors, and search padding are also configurable.

## Retained from 2.0.10
- POI diagnostics popup
- Raw names and rejected distances
- POI elevation labels and click-to-map
- Right-click POI edit, convert to manual, and delete
- Manual POIs
- Print report, GPX/KML export, Google Earth Pro, Google Earth Web KML import, and route library
