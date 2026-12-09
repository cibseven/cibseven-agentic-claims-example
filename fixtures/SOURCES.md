# Sources of the test documents

All names, policy numbers, license plates, places and claim details in these files are invented.

## Claim S-2026-0042 (VW ID.4)

All four photos go back to one real photo. The damage and the license plates were added afterwards. Say so when you
present the example. The attribution is also in [NOTICE](../NOTICE).

Base photo: "2020 Volkswagen ID.4 Pro (Netherlands) front view" by **Dennis Elzinga**,
<https://www.flickr.com/photos/97202111@N03/50841158482/>, via Wikimedia Commons
(<https://commons.wikimedia.org/wiki/File:2020_Volkswagen_ID.4_Pro_(Netherlands)_front_view.jpg>), licensed under
**CC BY 2.0** (<https://creativecommons.org/licenses/by/2.0/>). Source and license were checked on the Commons page on
2026-11-24.

CIB software GmbH edited the base photo in two steps:

1. **With an image model**, on 2026-11-24: it added accident damage at the front
   right (fender, bumper, headlight) and a German license plate. From that photo the same model made a close-up of the
   damage and a variant with the license plate changed to "KL 4711".
2. **With image processing on a canvas in the browser**, on 2026-11-25, without AI: the license plate the image model
   had drawn on the overview was painted over with the invented plate MA·CS 2026E, in the plate's position and
   perspective, with the registration seal moved along (typeface Bahnschrift, a DIN 1451 typeface close to the one on
   German plates). On the overview and on the variant with "KL 4711", the partly visible Dutch license plate of
   another car at the left edge was blurred.

| File | Shows | Made by |
|---|---|---|
| `s42-overview.jpg` | The VW with the damage and the license plate MA·CS 2026E | Steps 1 and 2 |
| `s42-detail.jpg` | Close-up of the damage; no license plate | Step 1 |
| `s42-overview-edited.jpg` | The same view with the license plate "KL 4711" | Step 1, and the blurred plate at the edge from step 2 |
| `s42-overview-blurred.jpg` | `s42-overview.jpg`, blurred until the license plate is not legible | Gaussian blur, standard deviation 10 px, edges extended |

The intermediate photos of the two steps are not part of this repository.

The simulated forensics service flags only `s42-overview-edited.jpg` as edited: it compares the SHA-256 of every image
it receives with the photos in this folder whose name contains "edited". A real image forensics service would flag
all four photos.

## Claim S-2026-0043: renderings instead of photos

The three pictures of S-2026-0043 are not photos: an image model made them on
2026-11-26 as 3D renderings of a car in the style of the VW ID.4 of S-2026-0042, without a brand, with scratches and a
dent at the front right and the invented license plate LB CB 4711. CIB software GmbH made them for this example; the
overview of S-2026-0042 served only as a model for the body shape. The claim stands for a report with generated
pictures: the photo check of the language model should say that they are not real photos (`photosReal` false), and
the agent then recommends a review. Say so when you present the example.

| File | Shows |
|---|---|
| `s43-photo1-overview.jpg` | Overview, scratches and a dent at the front right |
| `s43-photo2-detail.jpg` | Close-up of the damage, from the overview |
| `s43-photo3-rear-plate.jpg` | Rear with the license plate LB CB 4711, from the overview |

The simulated forensics service does not flag them: it knows only the edited photo of S-2026-0042.

## The claim reports

Both claim reports (PDF) were printed with Chromium from an HTML page made for them.

## Metadata

The JPEG files carry no metadata (no EXIF, XMP, C2PA or color profile), only the JFIF header. The PDF files carry
what the browser writes into every PDF: the browser as creator ("Chromium" or the user agent of a headless Chrome),
a title, producer "Skia/PDF" with its version, and the time of creation.
