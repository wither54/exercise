# Sleep Log

A phone app for the two forms the sleep clinic asked for before the Dec 27, 2026 study:

- **Two Week Sleep Diary** (American Academy of Sleep Medicine form)
- **Epworth Sleepiness Scale**

It draws the entries onto the clinic's original PDFs (`forms/`), so the output looks like the paper forms filled in by hand.

## Use

- **Log tab:** tap *Going to bed* at night. In the morning, tap *I'm up*, adjust when you think you fell asleep, and add any time you were awake. Tap C / M / E / A for caffeine, medicine, exercise and alcohol (leave the time blank for "now").
- **Diary tab:** the 14 noon-to-noon rows. Tap a row to fix any half-hour, letter or bed line.
- **Epworth tab:** answer the 8 questions.
- **PDFs tab:** build the filled forms, then share, print or save them.

The shading follows the clinic form's own convention: a full box is a full hour asleep. Here a half box is a half hour, and a half-hour counts as asleep if you slept for 15 or more of its 30 minutes.

## Data

Entries stay in the browser on the phone (localStorage). Nothing is sent anywhere. Add the page to the Home Screen so iOS keeps the data, and use *Export backup* on the PDFs tab now and then.

## Files

- `index.html`, `app.js`: the app
- `fill.js`: draws entries onto the PDFs (coordinates measured from the originals)
- `forms/`: the clinic's blank forms
- `vendor/pdf-lib.min.js`: [pdf-lib](https://github.com/Hopding/pdf-lib) 1.17.1 (MIT)
- `sw.js`: offline support for this folder only
