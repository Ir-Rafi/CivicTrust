# Dhaka photo privacy review

We visually reviewed 23 public street and traffic photographs from Wikimedia Commons, including crowded roads, backlighting, rain, distant traffic and two historical street scenes. We inspected the blurred previews and checked two missed motorcycle plates at full resolution. The sample was selected for troubleshooting. It has no complete set of face or plate labels, so it cannot establish recall or certify a photo for publication. It is separate from the planned Dhaka road-damage test.

## Results

| Inputs | Full-frame plate detections | Full frame plus overlapping crops | Face detections with crops enabled |
| --- | ---: | ---: | ---: |
| Commons thumbnails | 2 | 27 | 177 |
| Same 23 photos resized to a 1,024-pixel long edge, JPEG quality 85 | 5 | 28 | 105 |

The original detector left readable motorcycle plates in samples 21 and 27 at the downloaded resolution. The revised detector obscured both in the downloaded and resized sets. Sample 13 showed an unnecessary blur on a traffic signal in the resized set. Counts include possible false positives. A higher count alone does not measure accuracy.

The service still checks the full image. On images larger than 640 pixels it also runs the same model over up to four overlapping windows, merges overlapping boxes and retains the lower confidence for review. The default plate threshold remains 0.35. The face detector is unchanged.

Keep originals private. An officer must inspect each blurred copy before publication and withhold it if any face or number plate remains identifiable. A second reviewer should check an independent set, including night scenes, before a wider rollout.

## Reproduction

Use the linked Commons pages to identify each source. We requested thumbnails using the Commons imageinfo API with iiurlwidth=1024. Actual returned widths can differ. Verify downloaded bytes against the SHA-256 values below. For the second pass, use ImageMagick with `-resize "1024x1024>" -strip -quality 85`. This approximates browser compression. Run [inspect_blur.py](../ml-service/scripts/inspect_blur.py) on each folder using the original service at commit `6d5e57e` and the updated `yolov9t-640-plate-v2` service. All photo processing for this review ran locally. The repository contains no copies of these photos.

| Sample and Commons attribution | Licence | Plates before → after | Resized plates before → after | Download SHA-256 |
| --- | --- | ---: | ---: | --- |
| [01](https://commons.wikimedia.org/?curid=172980659) | Public domain | 0 → 0 | 0 → 0 | `19519df77d30f12d9d942bae509cda11f97807b59c8a9aa0b7ac6935d1b687ad` |
| [02](https://commons.wikimedia.org/?curid=69912297) | CC BY-SA 2.0 | 0 → 0 | 0 → 0 | `3c675c4d488591888809a0c571f01159ed04303b2758b13da5d54bb07706a09c` |
| [03](https://commons.wikimedia.org/?curid=34584033) | CC BY-SA 3.0 | 0 → 0 | 0 → 0 | `68a718d98d14ab8a69d05e149b1a266355ea04fbfbb7f02e476a946b974566f7` |
| [04](https://commons.wikimedia.org/?curid=60975195) | CC BY-SA 3.0 | 0 → 1 | 0 → 1 | `5b1c800122e9f1efba0b0932f73238c37229b9ca544efb945fba1fcf4e5a2eed` |
| [06](https://commons.wikimedia.org/?curid=79907452) | CC BY-SA 4.0 | 0 → 0 | 0 → 0 | `2561f8efbb106d61081d65ce8ae5b7cd034db5dd76217132e60d0354e475925f` |
| [07](https://commons.wikimedia.org/?curid=60081432) | CC BY 3.0 | 0 → 1 | 0 → 1 | `493c854a463a0d397105024bcb6b2ec964c8590b72a7e0cb8399181ceaa990b3` |
| [08](https://commons.wikimedia.org/?curid=60081471) | CC BY 3.0 | 0 → 0 | 0 → 1 | `98bf97c696fc62941b9b699800a7cac24bb274a97813c444f7c81ade22e84603` |
| [09](https://commons.wikimedia.org/?curid=60081441) | CC BY 3.0 | 0 → 0 | 0 → 0 | `072c493e2136abd49a4a91d52f0f7d844123f39a3e6b142cca4c449bf5063fc8` |
| [10](https://commons.wikimedia.org/?curid=172980681) | Public domain | 0 → 0 | 0 → 0 | `069f7acbcc6c8bddaa9b91d59c9ea0e8508d784f1bc16592b8131b27bc294a11` |
| [11](https://commons.wikimedia.org/?curid=130470432) | CC BY-SA 4.0 | 1 → 3 | 1 → 3 | `b2ea36357f80ff76ea5c248e58ad0a26a5ee986b0772c5615f127a18343736e5` |
| [12](https://commons.wikimedia.org/?curid=108781454) | CC BY-SA 4.0 | 0 → 3 | 0 → 2 | `501df807b038815befef9a04cd6269e1ecf4a2a6c5308622b8c78c256c3011da` |
| [13](https://commons.wikimedia.org/?curid=128153253) | CC BY-SA 4.0 | 0 → 0 | 1 → 1 | `914ca334528fa4ca062af0da131eae235f684ff3503bb596fe7f4d75f16185af` |
| [14](https://commons.wikimedia.org/?curid=149366466) | CC0 | 0 → 1 | 0 → 1 | `76269fefd8c6a817649a1a36ffad23274890c55d7af30346d608e107ba506d13` |
| [15](https://commons.wikimedia.org/?curid=69770563) | CC0 | 1 → 9 | 1 → 9 | `02e9fa0a8f9a4dce5e25964abd59bdec01682b1f91f2e58ea174c7296aa61054` |
| [16](https://commons.wikimedia.org/?curid=71417840) | CC BY 3.0 | 0 → 0 | 0 → 0 | `147097dbc55ee2e1ed1b2b1c3879a93d2d8adab1d2cd9cb063ceff4d6038fd51` |
| [17](https://commons.wikimedia.org/?curid=69786000) | CC0 | 0 → 3 | 0 → 3 | `5fd5b6e1e47db80a3f791604fa6caaa8d6b48eb019c41f66682b93d138e6b8a1` |
| [18](https://commons.wikimedia.org/?curid=174645050) | CC BY-SA 4.0 | 0 → 1 | 0 → 1 | `da6b556b793127368c080bb96b9f4c16b89c90eeea475d24db78837cc9435c61` |
| [19](https://commons.wikimedia.org/?curid=155358959) | CC BY-SA 4.0 | 0 → 2 | 0 → 2 | `fdb4b086b77ebd7dc364b72c3d220553e8094b96fa40958a6180a84a14c89f4b` |
| [20](https://commons.wikimedia.org/?curid=197940965) | CC BY-SA 4.0 | 0 → 1 | 1 → 1 | `99d1f04cb0baf7d63872155ba708df31892a799d712df05cbda34271d05e2b38` |
| [21](https://commons.wikimedia.org/?curid=197940964) | CC BY-SA 4.0 | 0 → 1 | 1 → 1 | `ac77ecf1ecc2ef473a270e358ac493167d064b6124ef759ab5d058da96515388` |
| [22](https://commons.wikimedia.org/?curid=6066592) | CC BY-SA 3.0 | 0 → 0 | 0 → 0 | `7ffd4ce953180ad044030272b30337096a18e51bbd8f2f920236070814e29302` |
| [27](https://commons.wikimedia.org/?curid=71442161) | CC BY 3.0 | 0 → 1 | 0 → 1 | `c98133ebe72da5dafb2839bbc92f562dbc724c93f276711846c0f07d63475418` |
| [28](https://commons.wikimedia.org/?curid=37430716) | CC BY-SA 4.0 | 0 → 0 | 0 → 0 | `ffd732dc5c6a504e22526cb6ae098833a59ec4c6ad25b939710ab4ec399536bb` |
