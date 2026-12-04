# frozen_string_literal: true

# A processing instruction at the root of the content of a text editor, for example "<?x d?>" between
# two paragraphs. TinyMCE loses it at an undo, and adds an empty paragraph after it at a second save.
# The plugin repairs both, for each text editor of the page.
RSpec.describe 'a processing instruction at the root of a text editor', :js do
  init_site

  before { open_post_in_editor(@post) }

  # The content that the text editor of the post returns after it gets the markup, gets a new paragraph
  # and undoes that change.
  def after_an_undo(markup)
    page.evaluate_script(<<~JS, markup)
      (function(markup){
        var editor = #{POST_TEXT_EDITOR};
        editor.setContent(markup);
        editor.undoManager.clear();
        editor.undoManager.add();
        editor.getBody().appendChild(editor.getDoc().createElement('p')).textContent = 'c';
        editor.undoManager.add();
        editor.undoManager.undo();
        return editor.getContent();
      })(arguments[0])
    JS
  end

  # The content that the text editor of the post returns after it gets the markup, gets a new paragraph,
  # undoes that change and does it again.
  def after_a_redo(markup)
    page.evaluate_script(<<~JS, markup)
      (function(markup){
        var editor = #{POST_TEXT_EDITOR};
        editor.setContent(markup);
        editor.undoManager.clear();
        editor.undoManager.add();
        editor.getBody().appendChild(editor.getDoc().createElement('p')).textContent = 'c';
        editor.undoManager.add();
        editor.undoManager.undo();
        editor.undoManager.redo();
        return editor.getContent();
      })(arguments[0])
    JS
  end

  # The content that the text editor of the post returns after it gets the markup and two changes, each
  # a new paragraph. The editor writes the level before the first change back between them. The paste
  # plugin makes a link of a pasted URL in that way.
  def after_two_changes_with_the_level_before_between(markup)
    page.evaluate_script(<<~JS, markup)
      (function(markup){
        var editor = #{POST_TEXT_EDITOR};
        var added = function(text){
          return function(){ editor.getBody().appendChild(editor.getDoc().createElement('p')).textContent = text; };
        };
        editor.setContent(markup);
        editor.undoManager.clear();
        editor.undoManager.add();
        editor.undoManager.extra(added('e'), added('f'));
        return editor.getContent();
      })(arguments[0])
    JS
  end

  # The contents that the text editor of the post returns at the third and at the first of four undo
  # levels, after an undo to each. The first level has the markup. The third level has the content
  # "without", which is the markup without its processing instruction.
  def at_two_undo_levels_with_the_same_content(markup, without)
    page.evaluate_script(<<~JS, markup, without)
      (function(markup, without){
        var editor = #{POST_TEXT_EDITOR}, manager = editor.undoManager;
        editor.setContent(markup);
        manager.clear();
        manager.add();
        editor.setContent('<p>b</p>');
        manager.add();
        editor.setContent(without);
        manager.add();
        editor.setContent(without + '<p>c</p>');
        manager.add();
        manager.undo();
        var third = editor.getContent();
        manager.undo();
        manager.undo();
        return [third, editor.getContent()];
      })(arguments[0], arguments[1])
    JS
  end

  # The content that the text editor of the post returns after it gets the markup, a key that changes
  # nothing, and a raw write of "raw" that is no undo. At the key, the editor compares the first undo
  # level with the document. The write comes in a second script, which is a later task of the page.
  def after_a_raw_write_that_is_no_undo(markup, raw)
    page.execute_script(<<~JS, markup)
      (function(markup){
        var editor = #{POST_TEXT_EDITOR};
        editor.setContent(markup);
        editor.undoManager.clear();
        editor.undoManager.add();
        editor.fire('keydown', {keyCode: 27});
        editor.fire('keyup', {keyCode: 27});
      })(arguments[0])
    JS
    page.evaluate_script(<<~JS, raw)
      (function(raw){
        var editor = #{POST_TEXT_EDITOR};
        editor.setContent(raw, {format: 'raw'});
        return editor.getContent();
      })(arguments[0])
    JS
  end

  # The content that the text editor of the post returns after it gets the markup, and gets its own
  # read of that markup again.
  def after_a_second_save(markup)
    page.evaluate_script(<<~JS, markup)
      (function(markup){
        var editor = #{POST_TEXT_EDITOR};
        editor.setContent(markup);
        editor.setContent(editor.getContent());
        return editor.getContent();
      })(arguments[0])
    JS
  end

  # The answer after the text editor of the post gets the markup, and gets a key that changes nothing,
  # Escape. It says if the editor is changed, gives the number of change events, and says if the
  # editor has an undo.
  def after_a_key_that_changes_nothing(markup)
    page.evaluate_script(<<~JS, markup)
      (function(markup){
        var editor = #{POST_TEXT_EDITOR}, changes = 0;
        editor.setContent(markup);
        editor.undoManager.clear();
        editor.undoManager.add();
        editor.setDirty(false);
        editor.on('change', function(){ changes++; });
        editor.fire('keydown', {keyCode: 27});
        editor.fire('keyup', {keyCode: 27});
        return [editor.isDirty(), changes, editor.undoManager.hasUndo()];
      })(arguments[0])
    JS
  end

  # An undo level holds the markup of each node at the root. TinyMCE leaves out a node that is no
  # element, text or comment.
  it 'gives back the processing instruction after an undo' do
    content = '<p>a</p><?x d?><p>b</p>'

    expect(after_an_undo(content).delete("\n")).to eq(content)
  end

  # TinyMCE makes an undo level in fragments for a document with a frame. It writes that level back
  # node by node, and removes a node that the level does not hold.
  it 'gives back the processing instruction after an undo of content with a frame' do
    content = '<p>a</p><?x d?><p><iframe src="about:blank"></iframe></p>'

    expect(after_an_undo(content).delete("\n")).to eq(content)
  end

  it 'gives back the processing instruction after a redo' do
    content = '<p>a</p><?x d?><p>b</p>'

    expect(after_a_redo(content).delete("\n")).to eq("#{content}<p>c</p>")
  end

  it 'keeps the processing instruction when the editor writes the level before back between two changes' do
    content = '<p>a</p><?x d?><p>b</p>'

    expect(after_two_changes_with_the_level_before_between(content).delete("\n")).to eq("#{content}<p>f</p>")
  end

  # Two undo levels can have the same content, the first with the processing instruction and a later
  # level without it. Each level gets back only the nodes that it had.
  it 'gives back the processing instruction only at the undo level that had it' do
    answer = at_two_undo_levels_with_the_same_content('<p>a</p><?x d?>', '<p>a</p>')

    expect(answer.map { |content| content.delete("\n") }).to eq(['<p>a</p>', '<p>a</p><?x d?>'])
  end

  # The editor reads the content of a level when it writes the level back, and when it compares two
  # levels. Only the write of the level gets the nodes of that level.
  it 'gives no processing instruction to a raw write that is no undo' do
    expect(after_a_raw_write_that_is_no_undo('<p>a</p><?x d?>', '<p>a</p>').delete("\n")).to eq('<p>a</p>')
  end

  # At the first key, TinyMCE compares the first undo level with a level that it makes from the
  # document, without the processing instruction. The two must be equal when the key changes nothing.
  it 'counts no change after a key that changes nothing' do
    expect(after_a_key_that_changes_nothing('<p>a</p><?x d?><p>b</p>')).to eq([false, 0, false])
  end

  # TinyMCE writes the text of a processing instruction encoded, at each write and at each read, and
  # it does not decode that text. Thus each save encodes the text one more time.
  [
    '<p>a</p><?php if ($a < $b) { echo "x&y"; } ?><p>b</p>',
    '<p>a <?php echo $a > 1 ? "y" : "n"; ?> b</p>',
    '<p>a</p><?x b &amp; c ?><p>d</p>',
    '<p>a</p><?x é ?><p>d</p>'
  ].each do |content|
    it "gives back the text of the processing instruction of #{content} as it was written at a second save" do
      instruction = /<\?[\s\S]*?\?>/

      expect(after_a_second_save(content)[instruction]).to eq(content[instruction])
    end
  end

  # A read with no_events has no PreProcess and no PostProcess event. The serializer of the editor
  # runs the steps of the hooks there too.
  it 'gives back the text of a processing instruction as it was written at a read with no_events' do
    answer = page.evaluate_script(<<~JS)
      (function(){
        var editor = #{POST_TEXT_EDITOR};
        editor.setContent('<p>a</p><?x b < c & d ?><p>e</p>');
        return editor.getContent({no_events: true});
      })()
    JS

    expect(answer[/<\?[\s\S]*?\?>/]).to eq('<?x b < c & d ?>')
  end

  # TinyMCE writes a line break after a processing instruction. At the next read, it puts that line
  # break in a paragraph when no block comes after it.
  ['<p>a</p><?x d?><!-- n --><p>b</p>', '<p>a</p><?x d?><?x e?><p>b</p>'].each do |content|
    it "adds no paragraph to #{content} at a second save" do
      expect(after_a_second_save(content).delete("\n")).to eq(content)
    end
  end

  it 'keeps a paragraph of the content after the processing instruction at a second save' do
    content = '<p>a</p><?x d?><p class="k"></p><!-- n -->'

    expect(after_a_second_save(content).delete("\n")).to eq(content)
  end

  # TinyMCE makes a paragraph of a "<br>" at the root, as it does of the line break that it writes.
  # That "<br>" is content, and stays. The parser gives the filters a "<br>" of the content before
  # or after the empty text: a "<br>" before the processing instruction changes that order.
  {
    "<p>a</p><?x d?>\n<br>\n<p>b</p>" => '<p>a</p><?x d?><br /><p>b</p>',
    "<p><br>c</p><?x d?>\n<br>\n<p>b</p>" => '<p><br />c</p><?x d?><br /><p>b</p>'
  }.each do |content, saved|
    it "keeps the line break of the content in #{content.inspect} at a second save" do
      expect(after_a_second_save(content).delete("\n")).to eq(saved)
    end
  end
end
