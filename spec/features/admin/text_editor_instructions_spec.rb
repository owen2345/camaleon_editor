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

  # At the first key, TinyMCE compares the first undo level with a level that it makes from the
  # document, without the processing instruction. The two must be equal when the key changes nothing.
  it 'counts no change after a key that changes nothing' do
    expect(after_a_key_that_changes_nothing('<p>a</p><?x d?><p>b</p>')).to eq([false, 0, false])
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
