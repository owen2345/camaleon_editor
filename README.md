# CamaleonEditor - Camaleon CMS Plugin

A visual drag-and-drop grid/content editor plugin for [Camaleon CMS](https://github.com/owen2345/camaleon-cms):
it adds a "Grid Editor" mode to the admin post editor, reusable grid templates, and a `grid_editor`
frontend shortcode.

![](screenshot.png)

## More Information:
https://camaleon.website/store/plugins/camaleon_editor

## Permissions

The plugin adds two role permissions under **Admin > Users > Roles**, both off by default
(administrators always have them):

- **Grid Editor** — use the editor in the post form and apply saved templates. Without it, a user
  gets the plain post editor.
- **Grid templates** — create, edit and delete the site's shared grid templates.

A template is markup the editor puts into the page of whoever applies it. From a **Grid templates**
holder, markup that core refuses as post content (scripts, event handlers, embedded objects) is
refused when the template is saved; it is never rewritten. The editor's own blocks are accepted,
the frame a Video block embeds YouTube or Vimeo in included. Administrators are not scanned, nor is a role core
trusts with unfiltered HTML (**Allow unfiltered HTML in post content**, for any post type). Server-side
code that owns its markup (a seed, an import) opts out with `template.unfiltered_description!`
before saving; without a signed-in author a template is scanned.

Only a template whose markup changes is scanned, so templates stored before the scan existed stay as
they are. To list the stored templates the scan would refuse today (read-only):

```bash
bundle exec rake camaleon_editor:security:scan_templates
```

Plugin settings stay under the core **plugins** permission. A role holding neither editor permission
is refused the grid-template endpoints.

## How a post is saved

**From the grid editor.** The post stores the grid as the grid editor exports it. The text editor
behind the grid editor does not rewrite it.

**From the text editor.** An author who leaves the grid editor for the text editor edits the
markup of the grid there. The post then stores the content of the text editor. A grid opened on
other post content gives that content back to the text editor.

**Back in the grid editor.** The result depends on the changes that the author made in the text
editor:

- No changes: the grid stays as the author left it.
- A changed grid: the grid is built again from it. The post stores that content, as the text
  editor wrote it, until the next change of the grid.
- Other content: there is no grid to build. The grid comes back as the author left it, and the
  post stores the grid. The other content stays in the text editor.

A grid opened on other post content is stored only after its first change. Until then, the post
keeps the content of the text editor.

**Before the page unloads.** Each text editor writes its content into its field, as a save does
(the grid export while the grid editor is visible). Before, TinyMCE wrote the raw markup of the
editor there, and a page that the author did not leave kept that markup in its fields. An editor
that TinyMCE hid, or an editor with the unload write disabled, writes nothing.

**A new text editor for the field.** A page can remove the text editor of a field and set up a new
one while the grid editor of the field stays. Camaleon does this when the author sorts a custom
field group. The grid editor then works with the new text editor, and the author stays in the
editor that was visible. While the grid editor is visible, the new text editor gets the grid export
as its content. A grid that has no export yet leaves the new text editor its content.

A grid editor can work with the text editor of another field. It then takes the new text editor of
that field too.

### Scripts

On a page that loads the grid editor, the text editors keep the scripts of their content. This
applies to a grid, an Editor block in its form, other post content, and markup written in the
source view.

- Each text editor of the page keeps scripts. This does not depend on its settings. If its list
  of valid elements has a rule for the script element, the editor keeps that rule.
- Pasted markup still loses its scripts.
- A script does not run in the editors. It runs on the public page.
- A text editor returns a script in its position, on its own line, with its text unchanged and
  with no paragraph around it. The attributes come back as the editor writes them (double quotes,
  `async=""`).
- A text editor ends a script at the same closing tag as a browser.
- TinyMCE 4.7.4 or later is necessary. The gem requires it from `tinymce-rails`.

### Processing instructions

On a page that loads the grid editor, each text editor keeps a processing instruction at the root
of its content. An example is `<?x d?>` between two paragraphs.

- An undo gives the processing instruction back. Without the plugin, TinyMCE loses it in a browser
  that makes a node of a processing instruction.
- A second save adds no empty paragraph after it.
- The text of each processing instruction comes back as it was written. Without the plugin,
  TinyMCE encodes that text one more time at each save: `<?x a < b ?>` becomes
  `<?x a &amp;lt; b ?>`. A read with `no_events` still gives the encoded text.

### Parts that the protect setting keeps

A page can give a text editor the `protect` setting of TinyMCE: a list of patterns, for example
`[/<%[\s\S]*?%>/g]`. TinyMCE keeps each match out of the editor and puts it back at a read. On a
page that loads the grid editor, a match also comes back in these places:

- In raw text, as it was written. Raw text is the text of a script, a style, a text area or a
  similar element.
- In an attribute value, as it was written. The editor writes each value in double quotation
  marks. A value with a match that holds a double quotation mark, and with no match that holds a
  single one, gets single quotation marks.
- In the content of a media element that the editor shows as a preview, as it was written. With
  `media_filter_html: true`, a match in an attribute value there comes back encoded.
- In a comment, as it was written, with the whole comment. A comment can also start at a `<!--` in
  a match, when the content after the match ends that comment before the next `<`. A match can also
  hold only the first or the last characters of a `<!--` or of a `-->`, and two matches can share
  it. Such a comment comes back with each whole match. A comment that starts in the content and that
  nothing closes ends at the end of the content, as a browser reads it. It comes back with an end:
  `-->`, or `--!>` after a `--!`.
- In a comment that ends in the match, as it was written, with the comment. A browser ends a comment
  at a `-->` in a match, and it ends `<!-->` and `<!--->` at once. The text after such a comment is
  text, as a browser reads it. An empty comment `<!-->` or `<!--->` before a match also comes back
  as it was written.
- After markup that ends in the match. A browser ends a comment with no `<!--`, for example from
  `<!x`, and the markup from `<?x` at the next `>`. A match can hold that `>`. A comment after that
  `>`, in the match or after it, comes back as it was written. An end tag with text after its name,
  for example `</x y`, and a doctype can end in a match too. When a comment starts in the rest of
  that match, that markup also comes back as it was written.
- After a `<!--` in such markup. A browser reads a `<!--` in the markup from `<!x` or `<?x` as text
  of that markup, up to its `>`. It reads a `<!--` in such an end tag and in a doctype in the same
  way. The editor starts a comment at that `<!--`, and reads it to the end of the comment of the
  match. Thus that markup comes back as it was written when a match follows it before the next
  `-->`. A match can also hold that `<!--` or the start of that markup.
- In a start tag with such a `<!--`, when the match holds the `<` of that tag. The editor reads no
  tag there, so the whole tag comes back as it was written. Such a start tag that nothing ends gets
  a `>` when a match in it is outside each quoted attribute value. It gets none when another tag
  can start in it, or when a browser reads it in a comment. An open quoted attribute value of that
  tag gets its quote before the `>`. Without that `>`, the tag comes back as it was written, and a
  read removes the closing tags that the editor adds after it.
- In such a start tag of an element with raw text, for example a script or a text area. A browser
  reads the content after that tag as text, up to the end tag of the element. Thus the tag comes
  back with that text and that end tag, as they were written. Without that end tag, the text goes
  on to the end of the content, and the content gets the end tag there. A `plaintext` element has
  no end tag, so its start tag takes the rest of the content.
- In markup that the editor does not read: a tag, a comment with no `<!--` or the markup from `<?`.
  A match can hold the start of that markup, or lie in it outside a quoted attribute value. The
  editor then writes the `>` of that markup as `&gt;`, or drops the match with a tag. Thus that
  markup comes back as it was written, from its start or from that match to its `>`. A start tag of
  an element with raw text also takes the text of that element, as the item before says. The start
  of that markup can also lie in other such markup, where a browser reads no tag.
- In a tag with code outside a quoted attribute value, for example `<div <%= x %>>`. A browser ends
  that tag at the `>` of the match, and the editor drops the match. The match is code of the page,
  so the tag goes on to its own `>`, and it comes back as it was written. When another `<` comes
  before that `>`, the tag ends at the end of the match.
- In markup that nothing ends. A browser reads the content after the start of such markup as that
  markup, to the end of the content. The editor reads tags there, and drops a match that it reads
  in such a tag. Then that markup comes back as it was written, from its start to the end of the
  content. A read removes the closing tags that the editor adds after it. The same applies to a tag
  that nothing ends after a match that holds its `<`, when the editor moves that tag.
- In a start tag that the editor does not read, with its element. For an element that the editor
  keeps, the editor gets an element in the place of that tag, and shows it. A read writes the tag
  as it was written, and the end tag with the name of that tag. The tag of a `br`, or of an element
  that the editor repeats or drops, stays a protected part. Then the end tag of the element is a
  protected part too.
- In such a tag after a change of its element in the editor. A read writes a changed attribute, a
  new attribute and a changed element name into the tag as it was written. It removes an attribute
  that the editor removed. The matches and the other attributes of the tag stay as they were
  written. A changed value keeps each match that it still holds, as that match was written.
- At the start of a tag that the editor reads but does not keep in its place. A match can end with
  the `<` of a start tag. The editor removes an empty element, and it drops or moves an element in
  a place where its schema does not allow it. It also writes a line break before the tag of a block
  element. The `<` of the match would not stay before that tag, so such a tag is kept as the item
  before says. Such a tag of an element with raw text is one part with its text and its end tag.
- At the start of an end tag that no start tag has. A match can end with the `</` of that tag. The
  editor drops that tag, so the match and the tag come back as one part.
- In a comment that only the editor reads. The editor reads a comment from each `<!--` to the next
  `-->`. It does so also in a tag whose `<` a match holds, where a browser reads none. A match
  after that `<!--` would come back as the text `<!--mce:protected …-->`. Thus that text comes back
  as it was written, from the `<!--` to the `-->` after the match.
- Before the `>` that ends markup with such a `<!--`. That `>` can be in the match, also in a
  `-->`, or in the text `<!--mce:protected …-->`. A `>` in a quoted attribute value does not end
  an end tag, also before the match or before the `<!--`. Such markup other than a start tag comes
  back with a `>` when nothing ends it, unless a browser reads it in a comment. Such an end tag
  with an open quoted attribute value comes back with that quote and a `>`. A processing
  instruction that the editor reads stays as the next item says.
- In a processing instruction, as it was written, with the whole processing instruction. The editor
  reads a processing instruction from `<?` and a name to the next `?>` or `/>`.
- In a CDATA section, as it was written, with the whole section. The editor reads a CDATA section
  from `<![CDATA[` to the next `]]>`.
- In a doctype, as it was written, with the whole doctype. The editor reads a doctype from
  `<!DOCTYPE` in capital letters to the next `>`, and drops it. A browser ends that doctype at
  the first `>` of the content, also in a match. A doctype that nothing ends comes back with a
  `>`, unless a browser reads it in a comment.
- At the start or the end of a tag. A match can start with the end of a tag (`>` or `/>`), or end
  with the start of a tag (`<` or `</`). Those characters stay in the content, and the tag stays a
  tag. The rest of the match comes back as it was written. The start of a tag counts only
  where a browser reads text: it starts no tag in another tag or in a comment. It also counts only
  for an element that the editor keeps, because the editor drops the tag of another element.
- In a tag that the match holds a part of. A match can end with the `<` and the first characters of
  the tag name. It can also start in a tag and hold its `>`. The part of the match in the tag
  stays in the content, and the tag stays a tag. A part with a `<` is code: the item on a tag with
  code applies to it.
- At the start or the end of a processing instruction. A match can end with the `<?`, start with
  the `?>`, or end with the `?>`. It can also hold only the `<` or the `>`, or only the `?` before
  the `>`. Those characters stay in the content, as the start and the end of a tag do.

The editor repairs content that is not well formed, and a tag that it does not read comes back as
it was written. The next write can then read other content. For this reason, a read of content
with such markup gives the content that the next write and read give back. Thus a second save
changes nothing. The read gives the content of the editor when the other content loses a match.

A match also comes back after an undo. With more than one pattern, a pattern does not match in a
match of an earlier pattern. A match that holds a match of an earlier pattern comes back as it was
written, with that match.

A later pattern reads one character, U+FFFC, in the place of each match of an earlier pattern. Thus
`[\s\S]*?` and `[^>]*` go through such a match, and `\w` does not. A lookahead or a lookbehind
cannot read the text of that match.

Limits:

- A `<!--` in a match starts a comment only when the content after the match ends that comment.
  Without that end, the match is code for the editor, for example a string with `<!--`. The same
  applies when a match holds a character of that end, or when a `<` of the content comes before
  that end. Thus the comment holds no tag of the content, and the editor writes a later `-->` in
  text as `--&gt;`.
- A match can hold only a part of a `<!--`. When the content holds the `<!` of that `<!--`, the
  comment starts in the content, and the limit above does not apply. When the match holds that `<`
  or that `!`, the limit above applies. With only the `<` in the content, the editor writes that
  `<` in text as `&lt;` when the match is code.
- The editor shows no element for some tags with a match outside a quoted attribute value. Its
  schema does not hold the element, or the editor moves, repeats or drops it. Such a tag and the
  end tag of its element still come back as they were written.
- A match that starts in a tag and holds its `>` breaks the tag when another match is in that tag
  before it. That other match can also hold only the start of the tag.
- A match can hold the `?>` that ends a processing instruction, with text before and after it.
  The match is code for the editor, so the processing instruction ends at the next `?>` or `/>`
  of the content. The editor shows no content before that end, and gives it back as it was
  written.
- The grid editor writes the matches in place of TinyMCE, and gives the editor an empty `protect`
  list. The fullpage plugin of TinyMCE then writes no match as a comment before it splits the page
  into its head and its body. A match in the head comes back as it was written, but an uppercase
  tag name in it comes back in lowercase. A match that holds `<body` or `</body` can split the page
  at the wrong place.
- TinyMCE reads the text `<!--mce:protected …-->` in the content as a comment of the `protect`
  setting, and gives back its match. In a match, that text comes back as it was written. A match
  that holds such a comment gets the match of that comment only at an undo. In a comment of the
  content, that text is a part of the comment, and its `-->` ends the comment. There it comes back
  as it was written when the editor reads the comment, or when the comment holds a match. That text
  also ends a comment that starts in a match, when no other `<` of the content comes before it.
- A style change in the editor, for example an alignment, loses a match in that style attribute.
  In a tag that the editor does not read, a new value of an attribute loses a match that it does
  not hold.
- With `media_filter_html: true`, the media plugin writes each style attribute of media content
  again. A match that is a whole declaration then comes back as the escaped comment, and a match
  in a color value comes back in lowercase.
- A read with `no_events` gives back a match in an attribute value with the encoding of an
  attribute value, for example `&lt;% x %&gt;`. That read has no `PostProcess` event, and the
  editor encodes each value.
- With `media_filter_html: true`, a read with `no_events` gives back a match in the text of media
  content encoded, for example `&lt;% x %&gt;`. That read has no `PostProcess` event, and the media
  plugin encodes the text after the filters of the grid editor. A comment with text there stays a
  comment.
- With `media_filter_html: true`, a read with `no_events` can change an empty comment in media
  content. The media plugin removes `<!---->`. It reads no empty comment in `<!-->` or `<!--->`,
  and that text comes back encoded. When a comment follows in the media content, `<!--->` comes
  back as it was written. There `<!-->` comes back as `<!-- >`, the start of a comment that ends
  with that comment.

### Permissions for a save

Core applies its rules to changed content, and the text editor's version of a grid is changed
content.

- The grid marker is a shortcode. To save a changed grid, a role needs **Allow shortcodes in
  content**.
- Changed content can have a script: an embed in a Text or Editor block, or a script that the
  text editor kept. Core stores it for an administrator or a role with unfiltered HTML. For other
  roles, core refuses the save with its message.

## Loading the editor on another admin page

The plugin loads the grid editor into the post form by itself. To offer it on a TinyMCE field of
another admin page (a theme settings page, another plugin's form), call the plugin's helper from
that page's controller or view, after checking the user may use the editor:

```ruby
camaleon_editor_append_editor_assets if can?(:manage, Plugins::CamaleonEditor::MainHelper::PERMISSION_USE)
```

The helper appends the editor's scripts and stylesheet, and tells the editor whether the user holds
the **Grid templates** permission, which decides whether **Templates > Save as template** is
offered. A page that appends the asset library directly still works: each time the Templates menu
is opened the editor asks `GET /admin/plugins/camaleon_editor/abilities`, which answers `{"manage_templates": true|false}`
to any user holding either editor permission, and offers the entry only on a `true`. The answer is
not kept, so a permission granted or taken away since shows without a reload.

## Development

The suite runs against a camaleon_cms-backed dummy Rails app under `spec/` (the Ruby version comes
from `.tool-versions`):

```bash
bundle install
(cd spec/dummy && RAILS_ENV=test bin/rails db:test:prepare)
bin/rspec
```

The `:js` feature specs drive a headless Chrome via Capybara + Selenium; a local Chrome install is
all they need (Selenium Manager resolves a matching chromedriver).

Lint with the same configuration CI enforces:

```bash
bin/rubocop
```

### What CI runs

Three sets of checks test this plugin. Two run on the events of this repository. One runs on the
events of camaleon_cms.

| Event | Check | Workflow | What it tests |
|---|---|---|---|
| A pull request or a `master` push in this repository | `CI / RSpec (camaleon_cms <version>)` and `CI / RuboCop` | `ci.yml` | The commit of this plugin, against the released camaleon_cms gem that `Gemfile.lock` pins |
| A pull request or a `master` push in this repository | `Camaleon master / Suite / RSpec` | `camaleon_master.yml`, which calls `core_compat.yml` | The commit of this plugin, against the `master` branch of camaleon_cms |
| A pull request or a `master` push in camaleon_cms | `camaleon_editor / RSpec`, on the camaleon_cms commit | `ecosystem.yml` of camaleon_cms, which calls `core_compat.yml` of this repository | The `master` branch of this plugin, against the camaleon_cms commit |

`core_compat.yml` holds the steps that run the suite against a camaleon_cms commit. It never starts
alone: one of the two callers in the table starts it.

The two checks against Camaleon code that is not released are advisory: a red check blocks no merge
and no release. In this repository, the job `Is master ahead of the release?` skips the suite when
Camaleon `master` has no commit after the release that `Gemfile.lock` pins.

### The suite against Camaleon `master`, locally

Point `CAMALEON_CMS_PATH` at a checkout of the `master` branch of camaleon_cms:

```bash
export RAILS_ENV=test CAMALEON_CMS_PATH=../camaleon-cms
rm -rf spec/dummy/tmp/cache spec/dummy/public/assets
bundle lock && bundle install
(cd spec/dummy && bin/rails db:test:prepare && bin/rails db:migrate)
bin/rspec
unset CAMALEON_CMS_PATH && git checkout Gemfile.lock spec/dummy/db/schema.rb && bundle install
```

The last line restores the lock and the schema of the released gem.

## Releasing

Bump `lib/camaleon_editor/version.rb`, cut a `## <version>` section in `CHANGELOG.md`, merge, then
run the **Release** workflow from the Actions tab on `master`, typing that same version. The
workflow refuses to run without a green CI run for the released commit, publishes the gem to
RubyGems, and creates the tag and GitHub release.
