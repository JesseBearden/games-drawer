# Finding a Jigsaw picture: three directions

Mock-ups made overnight on 2026-12-15, for the user to look at in the morning. Nothing here is built.

**What the user asked for (2026-12-15):**
- Search and a filter.
- Tags you can search, like "Dogs", "Art", "Outdoors", "Photo".
- Paging, since pictures will keep being added.
- About one page on a computer.
- Surprise me as its own tile. That tile is being built now, in the current picker.

Jigsaw is the most played game, so this is worth getting right.

**Today's problem:**
- 56 pictures in one grid.
- On a phone that's about 19 rows of 3.
- On a computer the picker is the right-hand column, three across, so the pictures alone run about
  2,600 px down the page.

The pictures are real screens of the current page with the picker swapped for a mock-up. The tags
on them are a first guess (see below).

## A. Search and tags over one grid, in pages (recommended)

![A](a-tags-and-pages.webp)

- **Layout:**
  - A search box ("Search, like dogs or flowers"), then a row of tags: All, Dogs, Animals, Flowers,
    Places, Paintings, Bright, Space.
  - Then one grid: Surprise me and Your photo first, then the pictures.
- **Phone:**
  - 12 at a time, then **Show more pictures**, which adds the next 12 below.
  - On a phone, pages you scroll are easier than page numbers.
- **Computer:**
  - The picker keeps the right column.
  - Everything else moves to the left column: How to play, Who's here and How many pieces.
  - 12 pictures a page with page numbers, so the whole page fits on one 1440 × 900 screen with the
    Start strip.
- **Why I'd pick it:**
  - It's exactly the list the user gave (search, filter, tags, pages, one screen).
  - Every picture is one tap or one page away.
  - It's the same grid people know today.
  - A tag is just a ready-made search, so the two never disagree.

## B. Shelves by kind, search above

![B](b-shelves.webp)

- **Layout:** a shelf per kind (Dogs, Animals, Flowers and gardens, Places, Bright and busy,
  Paintings, Fall and winter, From space). Each shelf is a row you swipe on a phone, with
  **See all 9** to open it.
- **Searching:** turns the shelves into one grid of matches.
- **Computer:** 4 pictures to a shelf, with Surprise me and Your photo as buttons by the heading.
- **Good:** browsing feels like a shop window, and new kinds of pictures get their own shelf.
- **Less good:**
  - Swiping sideways is easy to miss for the people this site is for.
  - It doesn't fit one computer screen: three or four shelves show, and the rest are below.

## C. A few picks on the page, all pictures in a sheet

![C](c-picks-and-all.webp)

- **The page:** shows only Surprise me, Your photo and 7 picks, a different few each time you come
  back.
- **See all 56 pictures:** opens a sheet with the search, the tags and the full grid. On a
  computer it's wide: 24 a page, 8 across.
- **Good:**
  - The page is short and calm.
  - The full catalogue can grow without touching the page.
- **Less good:**
  - Finding a favourite you played last week is always two steps.
  - A sheet over the page hides Who's here and the countdown while you look.

## Things any of them needs

- **Tags live with each picture** in `packages/shared/src/puzzle.ts`, and a picture can have
  several.
  - A search matches the picture's name and its tags.
  - It ignores case and plurals ("dog" finds Dogs).
  - Words that mean the same go with the tag (puppy, pup with Dogs).
  - Proposed tags for the 56 we have:
    - **Dogs:** Penny Pickles, Judy Jalapeño, Milli, Cricket, Leeloo, Noodle.
    - **Animals:** the dogs plus fox kits, baby goats, ducklings, puffins, flamingos, monarchs,
      reef fish, hen and chicks, bison.
    - **Flowers:** tulips, azaleas, wildflowers, lupines, Monet's garden.
    - **Places:** Vernazza, Sucia, painted houses, lighthouse, covered bridge, barns, beach huts,
      Havana cars, steam train, Peabody Library, Great Hall, rose window, rowboats, sailboat.
    - **Bright** (busy, colourful ones): markets, candy, toys, balloons, carousel, lobster buoys,
      pebbles.
    - **Paintings:** The Great Wave, La Grande Jatte, Van Gogh, Bruegel, Cézanne, Peaceable
      Kingdom, Teapot and Fruit.
    - **Space:** the nebulae, the Bahamas, plankton.
    - **Photo / Painting:** could be a tag on every picture too, as the user suggested.
- **Looking around is yours alone; the pick is the table's.**
  - With friends, each person searches and pages on their own.
  - Only tapping a picture changes what's picked for everyone, as today.
  - The picked picture shows its check wherever it is. If it's on another page, a line above the
    grid says what's picked ("Picked: Noodle"), so nobody has to hunt for it.
- **Continue a puzzle** (saved ones) stays above, as today.
- **Your photo and the table's photos** stay first, before the gallery.
- **Surprise me** respects the tag you're on: on Dogs, it picks a dog.
- **Recently played** could sort first, or get a tag of its own, later.

## Open questions for the user

1. Which direction: A, B or C?
2. The tag names: "Bright" (or "Bright and busy"), and whether to add Photo / Painting.
3. On a phone: Show more (keep scrolling) or page numbers like the computer?
