# frozen_string_literal: true

# The protect setting of a text editor keeps each match of its patterns out of the editor, as a
# comment. TinyMCE puts back a match only where its parser finds a comment. The plugin puts back
# a match in raw text (the text of a script, a text area or a similar element) as it was written.
# It puts back a match in an attribute value with the encoding of an attribute value.
RSpec.describe 'parts that the protect setting keeps', :js do
  init_site

  before do
    open_post_in_editor(@post)
    set_up_text_editors(%w[protected], <<~JS)
      cama_get_tinymce_settings({selector: selector, protect: [/<%[\\s\\S]*?%>/g], extended_valid_elements: 'textarea[*]'})
    JS
  end

  # The content that the text editor with the field id `id` returns after it gets the markup.
  def through_the_text_editor(markup, id: 'protected')
    page.evaluate_script(<<~JS, markup, id)
      (function(markup, id){
        var editor = tinymce.get(id);
        editor.setContent(markup);
        return editor.getContent();
      })(arguments[0], arguments[1])
    JS
  end

  # A browser reads `markup`. The helper returns the value of the attribute `name` of the first element
  # that `selector` finds, and the number of elements in the markup.
  def as_a_browser_reads(markup, selector, name)
    page.evaluate_script(<<~JS, markup, selector, name)
      (function(markup, selector, name){
        var body = new DOMParser().parseFromString(markup, 'text/html').body;
        return [body.querySelector(selector).getAttribute(name), body.querySelectorAll('*').length];
      })(arguments[0], arguments[1], arguments[2])
    JS
  end

  it 'gives back a part in the text of a script as it was written' do
    content = %(<script>var a = '<% x %>';</script>)

    expect(through_the_text_editor(content)).to eq(content)
  end

  # With element_format xhtml, the serializer of TinyMCE changes the text of a script or a style. It
  # removes a "<!--" at the start and a "-->" at the end of the text. Then it puts the text in a CDATA
  # section or in a comment.
  context 'with element_format xhtml' do
    before do
      set_up_text_editors(%w[xhtml], <<~JS)
        cama_get_tinymce_settings({selector: selector, protect: [/<%[\\s\\S]*?%>/g], element_format: 'xhtml', valid_children: '+body[style]', extended_valid_elements: 'svg[*]'})
      JS
    end

    it 'gives back a part at the start and at the end of the text of a script' do
      content = '<script><% x %></script><script>// <% y %></script>'

      expect(through_the_text_editor(content, id: 'xhtml').delete("\n"))
        .to eq('<script>// <![CDATA[<% x %>// ]]></script><script>// <![CDATA[// <% y %>// ]]></script>')
    end

    it 'gives back a part at the end of the text of a style' do
      content = '<style>p { color: red; } <% x %></style>'

      expect(through_the_text_editor(content, id: 'xhtml').delete("\n"))
        .to eq('<style><!--p { color: red; } <% x %>--></style>')
    end

    # In an svg element, a browser reads the comment of the part in a style as a comment node.
    it 'gives back a part at the start of the text of a style in an svg' do
      content = '<p><svg><style><% x %></style></svg></p>'

      expect(through_the_text_editor(content, id: 'xhtml').delete("\n"))
        .to eq('<p><svg><style><!--<% x %>--></style></svg></p>')
    end

    it 'gives back a part at the start of the text of a script that the serializer gets alone' do
      answer = page.evaluate_script(<<~JS)
        (function(){
          var editor = tinymce.get('xhtml');
          editor.setContent('<script><% x %></script>');
          return editor.serializer.serialize(editor.getBody().querySelector('script'));
        })()
      JS

      expect(answer.delete("\n")).to eq('<script>// <![CDATA[<% x %>// ]]></script>')
    end
  end

  it 'gives back a part in the text of a text area as it was written' do
    content = '<p>a <textarea>&lt;b&gt; <% x %></textarea></p>'

    expect(through_the_text_editor(content)).to eq(content)
  end

  # The editor writes each value in double quotation marks. A value with a part that holds such a
  # mark gets single quotation marks.
  it 'gives back a part in an attribute value as it was written' do
    part = %(<% x "y" <b> %>)
    answer = through_the_text_editor(%(<p><a title='#{part}' href="/x">a</a></p>))

    expect(answer).to eq(%(<p><a title='#{part}' href="/x">a</a></p>))
    # the part does not end the value, and adds no element
    expect(as_a_browser_reads(answer, 'a', 'title')).to eq([part, 2])
  end

  # The editor encoded a ">" of a match in a value, and the next save encoded the "&" of that text.
  it 'gives back code in an attribute value as it was written, also at a second save' do
    content = %(<p><a title="<%= t('a > b') %>" href="<%= url %>">x</a></p>)
    first = through_the_text_editor(content)

    expect(first).to eq(content)
    expect(through_the_text_editor(first)).to eq(first)
  end

  # A page can let a text editor keep template elements. The content of a template is not in the
  # tree of the document.
  it 'gives back a part in an attribute value in the content of a template' do
    set_up_text_editors(%w[templates], <<~JS)
      cama_get_tinymce_settings({selector: selector, protect: [/<%[\\s\\S]*?%>/g], extended_valid_elements: 'template[*]'})
    JS
    answer = through_the_text_editor(%(<template><span title="<% x %>">a</span></template>), id: 'templates')

    expect(answer.delete("\n")).to eq('<p><template><span title="<% x %>">a</span></template></p>')
  end

  # A browser keeps the letter case of an attribute name of an svg element (viewBox). The parser of
  # TinyMCE writes each attribute name in lowercase.
  it 'gives back a part in an attribute value with uppercase letters in its name' do
    set_up_text_editors(%w[drawings], <<~JS)
      cama_get_tinymce_settings({selector: selector, protect: [/<%[\\s\\S]*?%>/g], extended_valid_elements: 'svg[*]'})
    JS
    answer = through_the_text_editor(%(<p><svg viewBox="<% box %>">a</svg></p>), id: 'drawings')

    expect(answer).to eq('<p><svg viewbox="<% box %>">a</svg></p>')
  end

  # In an svg, a title is not raw text. A browser reads the comment of the part as a comment node,
  # and writes it as it is, not with "&lt;" and "&gt;".
  it 'gives back a part in the text of a title in an svg as it was written' do
    set_up_text_editors(%w[drawings], <<~JS)
      cama_get_tinymce_settings({selector: selector, protect: [/<%[\\s\\S]*?%>/g], extended_valid_elements: 'svg[*]'})
    JS
    answer = through_the_text_editor('<p><svg><title><% x %></title></svg></p>', id: 'drawings')

    expect(answer.delete("\n")).to eq('<p><svg><title><% x %></title></svg></p>')
  end

  # The parser of TinyMCE writes each style attribute again. It splits each declaration at its first
  # colon and lowercases a color value. A style attribute without a part is still written again.
  it 'gives back a style attribute with a part as it was written' do
    answer = through_the_text_editor(
      '<p style="<% css %>">a</p><p style="color: <% C %>; text-align: center">b</p><p style="COLOR:RED">c</p>'
    )

    expect(answer.delete("\n")).to eq(
      '<p style="<% css %>">a</p><p style="color: <% C %>; text-align: center">b</p>' \
      '<p style="color: red;">c</p>'
    )
  end

  # A write in the raw format does not go through the parser of TinyMCE.
  it 'gives back a style attribute with a part that a write in the raw format adds as it was written' do
    answer = page.evaluate_script(<<~JS)
      (function(){
        var editor = tinymce.get('protected');
        editor.setContent('<p style="<% css %>">a</p>', {format: 'raw'});
        return editor.getContent();
      })()
    JS

    expect(answer).to eq('<p style="<% css %>">a</p>')
  end

  # A read with no_events gives no PreProcess and no PostProcess event. The serializer of the
  # editor runs the steps of the hooks there too.
  it 'gives back a part in an attribute value as it was written at a read with no_events' do
    answer = page.evaluate_script(<<~JS)
      (function(){
        var editor = tinymce.get('protected');
        editor.setContent('<p data-x="<% x %>">a</p>');
        return editor.getContent({no_events: true});
      })()
    JS

    expect(answer).to eq('<p data-x="<% x %>">a</p>')
  end

  # The search for the attribute names walks the body only after a write that holds a part.
  it 'gives back a part in an attribute value that an insert adds after a write with no part' do
    answer = page.evaluate_script(<<~JS)
      (function(){
        var editor = tinymce.get('protected');
        editor.setContent('<p>a</p>');
        editor.selection.select(editor.getBody().firstChild, true);
        editor.selection.collapse(false);
        editor.insertContent('<span data-inserted="<% y %>">b</span>');
        return editor.getContent();
      })()
    JS

    expect(answer).to eq('<p>a<span data-inserted="<% y %>">b</span></p>')
  end

  # The media plugin shows an iframe as a preview element, and makes the iframe again at a read.
  it 'gives back a part in an attribute value of an iframe that the media plugin shows' do
    answer = through_the_text_editor(%(<p><iframe src="<% url %>"></iframe></p>))

    expect(answer).to eq('<p><iframe src="<% url %>"></iframe></p>')
  end

  # The live preview of an iframe holds the iframe, and the media plugin takes the width and the
  # height from it.
  it 'gives back a part in the width and the height of an iframe that the media plugin shows' do
    answer = through_the_text_editor(%(<p><iframe width="<% w %>" height="<% h %>" src="/x"></iframe></p>))

    expect(answer).to eq('<p><iframe src="/x" width="<% w %>" height="<% h %>"></iframe></p>')
  end

  # The media plugin shows no preview for a media element in a data-ephox-embed-iri element. There a
  # browser reads the content of the media element as markup.
  it 'gives back a part in the content of a video that the media plugin does not show' do
    answer = through_the_text_editor(
      %(<div data-ephox-embed-iri="/x"><video><% x %><source src="<% url %>"><textarea><% y %></textarea></video></div>)
    )

    expect(answer.delete("\n")).to eq(
      '<div data-ephox-embed-iri="/x"><video><% x %><source src="&lt;% url %&gt;">' \
      '<textarea><% y %></textarea></video></div>'
    )
  end

  # The serializer reads the content of a video as text, and keeps each attribute there.
  it 'adds no internal attribute to a style with a part in a video that the media plugin does not show' do
    answer = through_the_text_editor(
      %(<div data-ephox-embed-iri="/x"><video><source style="<% c %>" src="a.mp4"></video></div>)
    )

    expect(answer.delete("\n"))
      .to eq('<div data-ephox-embed-iri="/x"><video><source style="&lt;% c %&gt;" src="a.mp4"></video></div>')
  end

  # The media plugin keeps the content of a video as markup in an attribute of the preview element.
  # With media_filter_html true, the media plugin writes that markup again with its sanitizer.
  context 'with media_filter_html true' do
    before do
      set_up_text_editors(%w[filtered], <<~JS)
        cama_get_tinymce_settings({selector: selector, protect: [/<%[\\s\\S]*?%>/g], media_filter_html: true})
      JS
    end

    # The media plugin gives the style of a media element to its preview element. The parser of
    # TinyMCE does not see that style, and the serializer writes it again at a read.
    it 'gives back a style attribute with a part of a media element as it was written' do
      answer = through_the_text_editor(
        '<p><iframe style="<% css %>" src="/x"></iframe></p>' \
        '<p><video style="color: <% C %>"><source src="a.mp4"></video></p>',
        id: 'filtered'
      )

      expect(answer.delete("\n")).to eq(
        '<p><iframe style="<% css %>" src="/x"></iframe></p>' \
        '<p><video style="color: <% C %>" width="300" height="150"><source src="a.mp4" /></video></p>'
      )
    end

    it 'gives back a part in an attribute value of the content of a video, encoded' do
      answer = through_the_text_editor(%(<p><video><source src="<% url %>"></video></p>), id: 'filtered')

      expect(answer).to eq('<p><video width="300" height="150"><source src="&lt;% url %&gt;" /></video></p>')
    end

    it 'gives back a part in the text of the content of a video as it was written' do
      answer = through_the_text_editor(%(<p><video><% x = "<b onclick='y'>" %></video></p>), id: 'filtered')

      expect(answer).to eq(%(<p><video width="300" height="150"><% x = "<b onclick='y'>" %></video></p>))
    end

    # A read with no_events gives no PostProcess event. The step of the hook runs there too.
    it 'gives back a part in the text of the content of a video as it was written at a read with no_events' do
      answer = page.evaluate_script(<<~JS)
        (function(){
          var editor = tinymce.get('filtered');
          editor.setContent('<p><video><% x = "<b onclick=\\'y\\'>" %></video></p>');
          return editor.getContent({no_events: true});
        })()
      JS

      expect(answer).to eq(%(<p><video width="300" height="150"><% x = "<b onclick='y'>" %></video></p>))
    end

    # The media plugin makes the content of a video raw text for the editor. A browser reads a
    # comment there, and the end of a part ends that comment.
    it 'gives back a comment with a part in the content of a video as it was written' do
      answer = through_the_text_editor('<p><video><source src="a.mp4"><!-- n <% x %> --></video></p>', id: 'filtered')

      expect(answer).to eq('<p><video width="300" height="150"><source src="a.mp4" /><!-- n <% x %> --></video></p>')
    end

    it 'gives back a comment with a part in the content of a video as it was written at a read with no_events' do
      answer = page.evaluate_script(<<~JS)
        (function(){
          var editor = tinymce.get('filtered');
          editor.setContent('<p><video><source src="a.mp4"><!-- n <% x %> --></video></p>');
          return editor.getContent({no_events: true});
        })()
      JS

      expect(answer).to eq('<p><video width="300" height="150"><source src="a.mp4" /><!-- n <% x %> --></video></p>')
    end

    it 'gives back a comment that starts in a part in the content of a video as it was written' do
      answer = through_the_text_editor('<p><video><source src="a.mp4"><% x <!-- y %> --></video></p>', id: 'filtered')

      expect(answer).to eq('<p><video width="300" height="150"><source src="a.mp4" /><% x <!-- y %> --></video></p>')
    end

    # The protected part of a comment that starts in a match starts with that match, not with "<!--".
    # At a read with no_events, that match goes back as it was written too, also a tag in it.
    # The comment stays a comment.
    it 'gives back a comment that starts in a part in a video as it was written at a read with no_events' do
      markup = %(<p><video><source src="a.mp4"><% "<b onclick='y'>" <!-- z %> --></video></p>)
      answer = page.evaluate_script(<<~JS, markup)
        (function(markup){
          var editor = tinymce.get('filtered');
          editor.setContent(markup);
          return editor.getContent({no_events: true});
        })(arguments[0])
      JS

      expect(answer).to eq('<p><video width="300" height="150"><source src="a.mp4" />' \
                           "<% \"<b onclick='y'>\" <!-- z %> --></video></p>")
    end

    # A match can hold the last characters of the end of a comment. The protected part is then that
    # comment and the rest of the match. It can go on with a comment that starts in that match. At a
    # read with no_events, each comment stays a comment.
    [
      ['/>@@\\w+/g', '<!-- n -->@@a'],
      ['/>@@\\w+<!--/g', '<!-- n -->@@b<!-- y -->']
    ].each do |pattern, text|
      it "gives back #{text} in a video as it was written at a read with no_events" do
        set_up_text_editors(%w[ends], <<~JS)
          cama_get_tinymce_settings({selector: selector, protect: [#{pattern}], media_filter_html: true})
        JS
        answer = page.evaluate_script(<<~JS, %(<p><video><source src="a.mp4">#{text}</video></p>))
          (function(markup){
            var editor = tinymce.get('ends');
            editor.setContent(markup);
            return editor.getContent({no_events: true});
          })(arguments[0])
        JS

        expect(answer).to eq(%(<p><video width="300" height="150"><source src="a.mp4" />#{text}</video></p>))
      end
    end

    # The text of a protect comment in a match can end a comment whose "<!--" the content and that
    # match share. The comment stays a comment, and the text of the match after it goes back as it
    # was written.
    it 'gives back the text of a match after a protect comment text in a video at a read with no_events' do
      set_up_text_editors(%w[ends], <<~JS)
        cama_get_tinymce_settings({selector: selector, protect: [/--\\[\\w+\\][\\s\\S]*?@@/g], media_filter_html: true})
      JS
      comment = '<!--[x] <!--mce:protected %3C%25%20x%20%25%3E-->'
      markup = %(<p><video><source src="a.mp4">#{comment} <b onclick="y">t</b> @@</video></p>)
      answer = page.evaluate_script(<<~JS, markup)
        (function(markup){
          var editor = tinymce.get('ends');
          editor.setContent(markup);
          return editor.getContent({no_events: true});
        })(arguments[0])
      JS

      expect(answer).to eq('<p><video width="300" height="150"><source src="a.mp4" />' \
                           "#{comment} <b onclick=\"y\">t</b> @@</video></p>")
    end
  end

  # With media_filter_html false, the media plugin gives back the content of a video as it is.
  it 'gives back a part in the text of the content of a video as it was written' do
    set_up_text_editors(%w[unfiltered], <<~JS)
      cama_get_tinymce_settings({selector: selector, protect: [/<%[\\s\\S]*?%>/g], media_filter_html: false})
    JS
    answer = through_the_text_editor(%(<p><video><source src="a.mp4"><% x %></video></p>), id: 'unfiltered')

    expect(answer).to eq('<p><video width="300" height="150"><source src="a.mp4"><% x %></video></p>')
  end

  it 'gives back a comment with a part in the content of a video as it was written with media_filter_html false' do
    set_up_text_editors(%w[unfiltered], <<~JS)
      cama_get_tinymce_settings({selector: selector, protect: [/<%[\\s\\S]*?%>/g], media_filter_html: false})
    JS
    answer = through_the_text_editor('<p><video><source src="a.mp4"><!-- n <% x %> --></video></p>', id: 'unfiltered')

    expect(answer).to eq('<p><video width="300" height="150"><source src="a.mp4"><!-- n <% x %> --></video></p>')
  end

  # The page break plugin replaces each separator before the editor reads content. The plugin keeps
  # the separator where no page break can be, also in a part.
  context 'with a page break separator in a part' do
    it 'gives back the part in the text of a script and of a text area as it was written' do
      part = '<% <!-- pagebreak --> %>'
      content = %(<script>var a = '#{part}';</script><p>a <textarea>#{part}</textarea></p>)

      expect(through_the_text_editor(content).delete("\n")).to eq(content)
    end

    it 'gives back the part in an attribute value as it was written' do
      answer = through_the_text_editor(%(<p title="<% <!-- pagebreak --> %>">a</p>))

      expect(answer).to eq('<p title="<% <!-- pagebreak --> %>">a</p>')
    end

    # The media plugin keeps the content of a video escaped in an attribute of the preview element.
    # With media_filter_html true, the media plugin writes that content again with its sanitizer.
    it 'gives back the part in the content of a video' do
      set_up_text_editors(%w[filtered], <<~JS)
        cama_get_tinymce_settings({selector: selector, protect: [/<%[\\s\\S]*?%>/g], media_filter_html: true})
      JS
      part = '<% <!-- pagebreak --> %>'
      answer = through_the_text_editor(%(<p><video><source src="#{part}">#{part}</video></p>), id: 'filtered')

      expect(answer).to eq(
        %(<p><video width="300" height="150"><source src="&lt;% &lt;!-- pagebreak --&gt; %&gt;" />#{part}</video></p>)
      )
    end
  end

  # TinyMCE writes a part as a comment. In a comment, the end of that comment ends the comment
  # around it, and the rest of that comment shows as text.
  context 'with a part in a comment' do
    # The text editor gets the markup. The helper returns the text and the number of scripts that the
    # editor shows. It returns the same for the content that the editor gives back, as a browser reads
    # it. The editor shows no part, so the text of the content has no part.
    def as_the_editor_and_a_browser_read(markup)
      page.evaluate_script(<<~JS, markup)
        (function(markup){
          var editor = tinymce.get('protected');
          editor.setContent(markup);
          var read = function(root){
            var text = root.textContent.replace(/<%[\\s\\S]*?%>/g, '').replace(/[\\s\\u200B]/g, '');
            return [text, root.querySelectorAll('script').length];
          };
          var content = new DOMParser().parseFromString(editor.getContent(), 'text/html').body;
          return [read(editor.getBody()), read(content)];
        })(arguments[0])
      JS
    end

    # A browser ends "<!-->" and "<!--->" at once, and "<? <!-- ?>" at its first ">". The parser of
    # the editor reads a comment from the "<!--" to the next "-->".
    [
      '<p>a</p><!--><script>y()</script><p><% x %></p><!-- c --><p>b</p>',
      '<p>a</p><!---><script>y()</script><p><% x %></p><!-- c --><p>b</p>',
      '<p>a</p><? <!-- ?><script>y()</script><p><% x %></p><!-- c --><p>b</p>'
    ].each do |content|
      it "gives back #{content} with the text and the scripts that the editor shows" do
        editor, browser = as_the_editor_and_a_browser_read(content)

        expect(browser).to eq(editor)
      end
    end

    # A browser ends a comment at a "-->" in a match. The protected part is that comment and the
    # rest of the match.
    it 'gives back a comment that ends at a "-->" in a match, and the match, as they were written' do
      content = '<p>a</p><!-- n <% x --> y %><p>b</p>'

      expect(through_the_text_editor(content).delete("\n")).to eq(content)
    end

    # A browser reads the script after that comment as a script, and the editor shows it.
    it 'gives back a script after a comment that ends in a match as a script' do
      answer = through_the_text_editor('<p>a</p><!-- <% x --> %><script>y()</script><p>c</p> --><p>b</p>')

      expect(answer.delete("\n")).to eq('<p>a</p><!-- <% x --> %><script>y()</script><p>c</p><p>--&gt;</p><p>b</p>')
    end

    # The text after the match is text for a browser, and the editor encodes its ">".
    it 'gives back the text after a comment that ends in a match as text' do
      answer = through_the_text_editor('<p>a</p><!-- n <% x --> y %><p>z --></p><p>b</p>')

      expect(answer.delete("\n")).to eq('<p>a</p><!-- n <% x --> y %><p>z --&gt;</p><p>b</p>')
    end

    it 'gives back a comment with a match that ends at a "--!>" in a later match as it was written' do
      content = '<p>a</p><!-- <% m %> n <% x --!> y %><p>b</p>'

      expect(through_the_text_editor(content).delete("\n")).to eq(content)
    end

    # A browser reads a comment from "<!x" to the next ">", here the ">" of the "-->" in the match.
    # The editor reads "<!x" as text. The comment that starts in the rest of the match stays a
    # comment, and the match stays whole.
    it 'gives back a match that ends a "<!x" comment and starts a comment as it was written' do
      answer = through_the_text_editor('<p>a <!x <% y --> <!-- z %> --> b</p><p>c</p>')

      expect(answer.delete("\n")).to eq('<p>a &lt;!x <% y --> <!-- z %> --> b</p><p>c</p>')
    end

    # A browser ends "<!x" and "<?x" at the next ">", also at a ">" with no "--" before it. The
    # comment after that ">" is a comment for a browser, in the match or after it.
    ['<!x', '<?x'].each do |start|
      it "gives back a comment that starts in a match after the \">\" that ends a \"#{start}\" as it was written" do
        answer = through_the_text_editor("<p>a #{start} <% y > <!-- z %> --> b</p><p>c</p>")

        expect(answer.delete("\n")).to eq("<p>a #{start.sub('<', '&lt;')} <% y > <!-- z %> --> b</p><p>c</p>")
      end
    end

    # An end tag with text after its name and a doctype end at a ">" too. No comment starts in the
    # rest of the match, so the match stays whole, and the editor reads the start of the markup as
    # text.
    ['<!x', '<?x', '</x', '<!doctype'].each do |start|
      it "gives back a comment with a match after a match that ends a \"#{start}\" as it was written" do
        answer = through_the_text_editor("<p>a #{start} <% y > %> <!-- n <% z %> --> b</p><p>c</p>")

        expect(answer.delete("\n")).to eq("<p>a #{start.sub('<', '&lt;')} <% y > %> <!-- n <% z %> --> b</p><p>c</p>")
      end
    end

    # A browser that makes a node of a processing instruction ends "<?x" at the ">" of a "-->" too.
    it 'gives back a match that ends a "<?x" at a "-->" and starts a comment as it was written' do
      answer = through_the_text_editor('<p>a <?x <% y --> <!-- z %> --> b</p><p>c</p>')

      expect(answer.delete("\n")).to eq('<p>a &lt;?x <% y --> <!-- z %> --> b</p><p>c</p>')
    end

    # A browser ends "<!-->" and "<!--->" at once. The parser of the editor reads a comment from
    # there to the end of the comment of the match. Thus the empty comment is a protected part.
    ['<!-->', '<!--->'].each do |empty|
      it "gives back a \"#{empty}\" before a match as it was written" do
        content = "<p>a #{empty}<% x %> b</p><p>c #{empty} d <% y %></p>"

        expect(through_the_text_editor(content).delete("\n")).to eq(content)
      end
    end

    # The protected part of the second empty comment also ends a comment for the parser of the editor.
    it 'gives back two empty comments before a match as they were written' do
      content = '<p>a <!--><strong>b</strong><!---> c <% x %></p>'

      expect(through_the_text_editor(content).delete("\n")).to eq(content)
    end

    # A browser reads a "<!--" in a comment with no "<!--" at its start, and in the markup from "<?x",
    # as text of that markup. The parser of the editor starts a comment at that "<!--", and reads it
    # to the end of the comment of the match. Thus the whole markup is a protected part.
    # A browser reads an end tag with text after its name and a doctype in the same way, and it makes
    # no node of them.
    ['<!x', '<?x', '</ ', '<? ', '</x', '<!doctype', '<!DOCTYPE'].each do |start|
      it "gives back a \"<!--\" in the markup from \"#{start}\" before a comment with a match as it was written" do
        content = "<p>a #{start} <!-- > b</p><!-- n <% y %> --><p>c</p>"

        expect(through_the_text_editor(content).delete("\n")).to eq(content)
      end
    end

    it 'gives back a "<!--" in a comment with no "<!--" at its start before a match as it was written' do
      content = '<p>a <!x <!-- > b <% y %> c</p><p>d</p>'

      expect(through_the_text_editor(content).delete("\n")).to eq(content)
    end

    # The protected part of the second markup also ends a comment for the parser of the editor.
    it 'gives back a "<!--" in each of two comments with no "<!--" at their start as it was written' do
      content = '<p>a <!x <!-- > b <!y <!--> c</p><!-- n <% y %> --><p>d</p>'

      expect(through_the_text_editor(content).delete("\n")).to eq(content)
    end

    # The markup can hold a match before its "<!--". The protected part holds that match too.
    it 'gives back a "<!--" after a match in a comment with no "<!--" at its start as it was written' do
      set_up_text_editors(%w[both], <<~JS)
        cama_get_tinymce_settings({selector: selector, protect: [/<%[\\s\\S]*?%>/g, /\\[\\w+\\]/g]})
      JS
      content = '<p>a <!x [w] <!-- > b</p><!-- n <% y %> --><p>c</p>'

      expect(through_the_text_editor(content, id: 'both').delete("\n")).to eq(content)
    end

    # A match can hold the ">" that ends the markup. The protected part goes on to the end of that
    # match. A comment can also start in the rest of that match. That ">" can also be the ">" of
    # a "-->" in the match. A ">" in a quoted attribute value does not end an end tag for a browser.
    [
      '<p>a <!x <!-- <% y > w %> b</p><p>c</p>',
      '<p>a <?x<!-- n <% y > w %> b</p><p>c</p>',
      '<p>a <!x <!-- <% y > <!-- z %> --> b</p><p>c</p>',
      '<p>a <!x <!-- <% a --> b %> c</p><p>d</p>',
      '<p>a </x <!-- <% y > w %> b</p><p>c</p>',
      '<p>a </x <!-- <% a --> b %> c</p><p>d</p>',
      '<p>a </x <!-- > b <% y %> c</p><p>d</p>',
      '<p>a </x k="<!-- >" r> b</p><!-- n <% y %> --><p>c</p>',
      '<p>a </x k="<% y > " r> <!-- z %> --> b</p><p>c</p>',
      # That value can hold a ">" before the match or before the "<!--". It can also hold the text
      # of a protect comment.
      '<p>a </x k="q>" <% y > <!-- z %> --> b</p><p>c</p>',
      '<p>a </x k="q>" <!-- > b</p><!-- n <% y %> --><p>c</p>',
      "<p>a </x k='q>' <!-- <% y > w %> b</p><p>c</p>",
      '<p>a </x k="<!--mce:protected %3C%25%20x%20%25%3E-->" <% y > <!-- z %> --> b</p><p>c</p>',
      # A match can hold a "<!--" in an end tag that the match does not end. A browser reads that
      # "<!--" as text of the end tag. The editor reads the end tag as text, and starts a comment
      # at that "<!--". Thus the whole end tag is a protected part.
      '<p>a </x k="<% y > <!-- z %> --> b" r> c</p><p>d</p>',
      '<p>a </x k="<% y > <!-- z --> %> b" r> c</p><p>d</p>',
      # The editor reads a doctype from "<!DOCTYPE" to the next ">", and drops it. It gets a match
      # as a protect comment, and the ">" of that comment ends the doctype. A browser ends the
      # doctype at the first ">" of the content, also in a match.
      '<p>a <!DOCTYPE <% y > w %> b</p>',
      '<p>a <!DOCTYPE <% y > %> <!-- n <% z %> --> b</p><p>c</p>',
      '<p>a</p><!DOCTYPE <% z %>',
      # A browser reads no doctype in a comment or in raw text, and the editor reads none there.
      '<p>a <!-- <!DOCTYPE <% z %> > --> b</p>',
      '<script><!DOCTYPE <% z %> ></script><p>a</p>',
      # The editor reads a CDATA section from "<![CDATA[" to the next "]]>", and writes a comment of
      # the protect setting in it as text. Thus a CDATA section with a match is one protected part.
      '<p>a <![CDATA[ <% y %> ]]> b</p><p>c</p>',
      '<p>a</p><![CDATA[ <% x > y %> ]]><p>c</p>',
      '<p>a <![CDATA[ k <![CDATA[ <% y %> <!-- z ]]> b</p><p>c</p>',
      # The editor starts no comment at a "<!--" before the match in that section.
      '<p>a <![CDATA[ <!-- n <% y %> ]]> b</p><p>c</p>',
      '<p>a <![CDATA[ <!-- <% y %> --> ]]> b</p><p>c</p>'
    ].each do |content|
      it "gives back #{content} as it was written" do
        expect(through_the_text_editor(content).delete("\n")).to eq(content)
      end
    end

    # Markup that nothing ends goes on to the end of the content. It comes back with a ">", as a
    # comment that nothing closes comes back with an end.
    it 'gives back a "<!--" and a match in a comment with no "<!--" at its start that nothing ends' do
      set_up_text_editors(%w[both], <<~JS)
        cama_get_tinymce_settings({selector: selector, protect: [/<%[\\s\\S]*?%>/g, /\\[\\w+\\]/g]})
      JS
      answer = through_the_text_editor('<p>a</p><!x <!-- [w]', id: 'both')

      expect(answer.delete("\n")).to eq('<p>a</p><!x <!-- [w]>')
    end

    # The editor reads a processing instruction from "<?" and a name to the next "?>" or "/>", and
    # starts no comment in it. That processing instruction comes back as it did before.
    it 'gives back a "<!--" in a processing instruction of the editor that ends in a match as it was written' do
      set_up_text_editors(%w[both], <<~JS)
        cama_get_tinymce_settings({selector: selector, protect: [/<\\?php[\\s\\S]*?\\?>/g, /<%[\\s\\S]*?%>/g]})
      JS
      content = '<p>k <?x<!-- n <?php a > b ?> c</p>'

      expect(through_the_text_editor(content, id: 'both').delete("\n")).to eq(content)
    end

    # The text of a protect comment in the content ends the markup, as its "-->" does for a browser.
    ['<!x', '</ ', '</x', '<!doctype'].each do |start|
      it "gives back a \"<!--\" in the markup from \"#{start}\" that a protect comment text ends as it was written" do
        content = "<p>a #{start} <!-- <!--mce:protected %3C%25%20x%20%25%3E--> b <% y %> c</p><p>d</p>"

        expect(through_the_text_editor(content).delete("\n")).to eq(content)
      end
    end

    # A browser makes no node of an end tag with text after its name, or of a doctype. The editor
    # reads "</x " and "<!doctype" as text, and it drops a "<!DOCTYPE" with the text up to the next
    # ">". Thus the protected part of the comment starts at that markup.
    ['</x', '<!doctype', '<!DOCTYPE'].each do |start|
      it "gives back a \"#{start}\" that ends in a match before a comment in that match as it was written" do
        content = "<p>a #{start} <% y > <!-- z %> --> b</p><p>c</p>"

        expect(through_the_text_editor(content).delete("\n")).to eq(content)
      end
    end

    # A match in a doctype of the editor comes back with the whole doctype. The editor reads the
    # start of a comment with no "<!--" as text, and a doctype after it. A doctype that nothing
    # ends gets a ">".
    {
      '<p>a <!DOCTYPE [w] html> b</p>' => '<p>a <!DOCTYPE [w] html> b</p>',
      '<p>a <!DOCTYPE b <!DOCTYPE [w] > c</p>' => '<p>a <!DOCTYPE b <!DOCTYPE [w] > c</p>',
      '<p>a <!x <!DOCTYPE [w] > b</p>' => '<p>a &lt;!x <!DOCTYPE [w] > b</p>',
      '<p>a</p><!DOCTYPE [w]' => '<p>a</p><!DOCTYPE [w]>'
    }.each do |content, read|
      it "gives back the doctype with a match of #{content}" do
        set_up_text_editors(%w[both], <<~JS)
          cama_get_tinymce_settings({selector: selector, protect: [/<%[\\s\\S]*?%>/g, /\\[\\w+\\]/g]})
        JS

        expect(through_the_text_editor(content, id: 'both').delete("\n")).to eq(read)
      end
    end

    # The listener reads a long content in pieces: each read of DOMParser takes only the text after
    # a place where a browser reads markup. Content of more than 4096 characters has such places.
    it 'gives back each markup with a match of a long content as it was written' do
      markup = '<p>a <!x <!-- <% y > w %> b</p><p>c </x <!-- <% a --> b %> d</p><p>e <!-- n <% z %> --> f</p>'
      content = Array.new(60) { |number| "#{markup}<div><p>text #{number} #{'t' * 40}</p></div>" }.join

      expect(through_the_text_editor(content).delete("\n")).to eq(content)
    end

    # A match can hold the start of markup, for example a "</". One read of DOMParser says for each
    # such match whether a browser reads markup at that start. With one read for each match, the
    # time of a write grows with the square of the content, and this write takes many seconds.
    it 'writes a long content with many matches that hold the start of markup in a short time' do
      set_up_text_editors(%w[starts], <<~JS)
        cama_get_tinymce_settings({selector: selector, protect: [/\\{\\{[\\s\\S]*?\\}\\}/g]})
      JS
      content = '<p>a {{ "</" }} b</p>' * 4000

      read, milliseconds = page.evaluate_script(<<~JS, content)
        (function(markup){
          var editor = tinymce.get('starts'), start = performance.now();
          editor.setContent(markup);
          return [editor.getContent(), performance.now() - start];
        })(arguments[0])
      JS

      expect(read.delete("\n")).to eq(content)
      expect(milliseconds).to be < 10_000
    end

    # Content in one svg element has no safe place for a read of DOMParser. With one read of the
    # whole content for each match, this write takes many seconds too. So does a write that
    # searches the whole content for a CDATA section before each match.
    it 'writes a long svg element with many matches that hold the start of markup in a short time' do
      set_up_text_editors(%w[starts], <<~JS)
        cama_get_tinymce_settings({selector: selector, protect: [/\\{\\{[\\s\\S]*?\\}\\}/g]})
      JS
      content = "<svg>#{'<g><text>a {{ "</" }} b</text></g>' * 24_000}</svg>"

      milliseconds = page.evaluate_script(<<~JS, content)
        (function(markup){
          var editor = tinymce.get('starts'), start = performance.now();
          editor.setContent(markup);
          return performance.now() - start;
        })(arguments[0])
      JS

      expect(milliseconds).to be < 10_000
    end

    # A text with no ">" has no safe place. Each match there leaves markup open for the match after
    # it. With one read of that text for each match, this write takes many seconds too.
    it 'writes a long text with many matches that hold the start of markup in a short time' do
      set_up_text_editors(%w[starts], <<~JS)
        cama_get_tinymce_settings({selector: selector, protect: [/\\{\\{[\\s\\S]*?\\}\\}/g]})
      JS
      content = "<p>#{'a {{ "</" }} b ' * 8000}</p>"

      milliseconds = page.evaluate_script(<<~JS, content)
        (function(markup){
          var editor = tinymce.get('starts'), start = performance.now();
          editor.setContent(markup);
          return performance.now() - start;
        })(arguments[0])
      JS

      expect(milliseconds).to be < 10_000
    end

    # A match in a CDATA section of an svg element is text for a browser. With one read of the
    # whole content for each such match, this write takes many seconds too.
    it 'writes a long svg element with many matches in CDATA sections in a short time' do
      set_up_text_editors(%w[starts], <<~JS)
        cama_get_tinymce_settings({selector: selector, protect: [/\\{\\{[\\s\\S]*?\\}\\}/g]})
      JS
      content = "<svg>#{'<g><text><![CDATA[ a {{ "</" }} b ]]></text></g>' * 4000}</svg>"

      milliseconds = page.evaluate_script(<<~JS, content)
        (function(markup){
          var editor = tinymce.get('starts'), start = performance.now();
          editor.setContent(markup);
          return performance.now() - start;
        })(arguments[0])
      JS

      expect(milliseconds).to be < 10_000
    end

    # A doctype of the editor with a match is a protected part. It can lie in an end tag, before or
    # after a "<!--" of that end tag. The protected part of the end tag then takes its place. Such a
    # doctype can also hold the ">" that ends the end tag.
    [
      '<p>a </x k="<!DOCTYPE [w] > <!-- [w] -->" r> b</p><p>c</p>',
      '<p>a </x k="<!-- [w] --> <!DOCTYPE [w] > c" r> b</p><p>d</p>',
      '<p>a </x k="<!-- [w] --> <!DOCTYPE [w] > c" <!DOCTYPE [w] r> b</p><p>d</p>'
    ].each do |content|
      it "gives back the end tag with a doctype of #{content} as it was written" do
        set_up_text_editors(%w[both], <<~JS)
          cama_get_tinymce_settings({selector: selector, protect: [/<%[\\s\\S]*?%>/g, /\\[\\w+\\]/g]})
        JS

        expect(through_the_text_editor(content, id: 'both').delete("\n")).to eq(content)
      end
    end

    # The ">" of the "-->" ends the end tag, and the text after it is text.
    it 'gives back a "<!--" and a match in an end tag after a ">" in a quoted attribute value' do
      set_up_text_editors(%w[both], <<~JS)
        cama_get_tinymce_settings({selector: selector, protect: [/<%[\\s\\S]*?%>/g, /\\[\\w+\\]/g]})
      JS
      answer = through_the_text_editor('<p>a </x k="q>" <!-- [w] -->" r> b</p><p>c</p>', id: 'both')

      expect(answer.delete("\n")).to eq('<p>a </x k="q>" <!-- [w] -->" r&gt; b</p><p>c</p>')
    end

    # A quoted attribute value can be open at the end of an end tag that nothing ends. Only that
    # quote and a ">" end the end tag.
    { '"' => '<p>a</p></x k="b <!-- [w] \' c', "'" => "<p>a</p></x k='b <!-- [w] \" c" }.each do |quote, content|
      it "gives back a \"<!--\" and a match in an end tag that nothing ends with #{quote} and a \">\"" do
        set_up_text_editors(%w[both], <<~JS)
          cama_get_tinymce_settings({selector: selector, protect: [/<%[\\s\\S]*?%>/g, /\\[\\w+\\]/g]})
        JS

        expect(through_the_text_editor(content, id: 'both').delete("\n")).to eq("#{content}#{quote}>")
      end
    end

    it 'gives back a "<!--" and a match in an end tag that nothing ends' do
      set_up_text_editors(%w[both], <<~JS)
        cama_get_tinymce_settings({selector: selector, protect: [/<%[\\s\\S]*?%>/g, /\\[\\w+\\]/g]})
      JS
      answer = through_the_text_editor('<p>a</p></x <!-- [w]', id: 'both')

      expect(answer.delete("\n")).to eq('<p>a</p></x <!-- [w]>')
    end

    # A match can hold the "<" of a start tag with a "<!--". Such a start tag that nothing ends gets
    # a ">" too. Otherwise the first closing tag that the editor adds ends the tag, and the next
    # save adds that closing tag again.
    {
      '<p>a</p>@@b<x <!-- n [w] c' => '<p>a</p>@@b<x <!-- n [w] c>',
      '<p>a</p>@@b<x [w] y="<!-- n [w] c' => '<p>a</p>@@b<x [w] y="<!-- n [w] c">',
      '<ul><li>x</li><li>@@b<x <!-- n [w] c' => '<ul><li>x</li><li>@@b<x <!-- n [w] c></li></ul>'
    }.each do |content, read|
      it "gives back the start tag that nothing ends of #{content} with a \">\", also at a second save" do
        set_up_text_editors(%w[ends], <<~JS)
          cama_get_tinymce_settings({selector: selector, protect: [/@@\\w+<[!?\\/]?/g, /\\[\\w+\\]/g]})
        JS
        first = through_the_text_editor(content, id: 'ends')

        expect(first.delete("\n")).to eq(read)
        expect(through_the_text_editor(first, id: 'ends')).to eq(first)
      end
    end

    # With each match in a quoted attribute value, the editor reads a tag when the start tag has its
    # end. It can then drop that tag with its matches at the next save. Thus such a start tag gets
    # no end.
    ['<p>a</p>@@b<x y="<!-- n [w] c', '<p>a</p>@@b<a href="<!-- n [w] -->"'].each do |content|
      it "gives back the start tag that nothing ends of #{content} with no end" do
        set_up_text_editors(%w[ends], <<~JS)
          cama_get_tinymce_settings({selector: selector, protect: [/@@\\w+<[!?\\/]?/g, /\\[\\w+\\]/g]})
        JS

        expect(through_the_text_editor(content, id: 'ends').delete("\n")).to eq(content)
      end
    end

    # A browser reads the content after the start tag of an element with raw text as text, up to the
    # end tag of that element. Without that end tag, the tag takes the rest of the content, and the
    # content gets the end tag. The editor then adds its closing tags after it.
    %w[textarea script style title iframe xmp noembed noframes].each do |name|
      it "gives back the start tag of a #{name} element with no end tag with the content after it" do
        set_up_text_editors(%w[ends], <<~JS)
          cama_get_tinymce_settings({selector: selector, protect: [/@@\\w+<[!?\\/]?/g, /\\[\\w+\\]/g]})
        JS
        content = "<p>a @@b<#{name} <!-- n [w] > c</p><p>d</p>"
        first = through_the_text_editor(content, id: 'ends')

        expect(first.delete("\n")).to eq("#{content}</#{name}></p>")
        expect(through_the_text_editor(first, id: 'ends')).to eq(first)
      end
    end

    # Such a start tag that nothing ends gets a ">" before the end tag of its element.
    it 'gives back the start tag of a text area that nothing ends with a ">" and the end tag' do
      set_up_text_editors(%w[ends], <<~JS)
        cama_get_tinymce_settings({selector: selector, protect: [/@@\\w+<[!?\\/]?/g, /\\[\\w+\\]/g]})
      JS
      first = through_the_text_editor('<ul><li>x</li><li>@@b<textarea <!-- n [w] c', id: 'ends')

      expect(first.delete("\n")).to eq('<ul><li>x</li><li>@@b<textarea <!-- n [w] c></textarea></li></ul>')
      expect(through_the_text_editor(first, id: 'ends')).to eq(first)
    end

    # Markup that nothing ends, and that gets no end, goes on to the end of the content. The editor
    # writes the closing tags of its open elements after it, and a read removes them. Otherwise a
    # browser reads those tags as text of that markup, and the next save reads other content.
    #
    # A plaintext element has no end tag: a browser reads all the content after its start tag as
    # text. Thus that tag takes the rest of the content, and gets no end either.
    [
      '<ul><li>x</li><li>@@b<x y="<!-- n [w] c',
      '<ul><li>x</li><li>@@b<x <!-- n <y [w] c',
      '<p>a @@b<plaintext <!-- n [w] > c</p><p>d</p>',
      '<p>a @@b<plaintext [w]>t</p><p>d</p>'
    ].each do |content|
      it "gives back the markup that gets no end of #{content} as it was written, also at a second save" do
        set_up_text_editors(%w[ends], <<~JS)
          cama_get_tinymce_settings({selector: selector, protect: [/@@\\w+<[!?\\/]?/g, /\\[\\w+\\]/g]})
        JS
        first = through_the_text_editor(content, id: 'ends')

        expect(first.delete("\n")).to eq(content)
        expect(through_the_text_editor(first, id: 'ends')).to eq(first)
      end
    end

    # A match can hold the start of markup that the editor does not read: a tag, a comment with no
    # "<!--" or the markup from "<?". The editor then reads the rest of that markup as text, and
    # writes its ">" as "&gt;". Thus that markup is a protected part, from that match to its ">".
    context 'with markup whose start a match holds and whose ">" the editor reads as text' do
      before do
        set_up_text_editors(%w[unread], <<~JS)
          cama_get_tinymce_settings({selector: selector, protect: [/@@\\w+<[!?\\/]?/g, /\\[\\w+\\]/g, /\\{\\{[\\s\\S]*?\\}\\}/g]})
        JS
      end

      [
        '<p>a @@b<x @@c<textarea y>t</p><p>d</p>',
        '<p>a @@b<x [w] y="<b>"> c</p><p>d</p>',
        '<p>a @@b<!x y> c</p><p>d</p>',
        '<p>a @@b<?x y> c</p><p>d</p>',
        '<p>a @@b</x y [w]> c</p><p>d</p>',
        '<p>a {{ x <b }} c> d</p><p>e</p>'
      ].each do |content|
        it "gives back the markup of #{content} as it was written" do
          expect(through_the_text_editor(content, id: 'unread').delete("\n")).to eq(content)
        end
      end

      # A tag of the content can hold the ">" that ends the markup for a browser. The editor reads
      # that tag, and gives the content back as it was written. Such content gets no protected
      # part, so the editor shows its text.
      it 'shows the text after a match with a "<" when a tag of the content ends that markup' do
        content = '<p>a {{ if n <b }} yes {{ end }}</p><p>ok</p>'
        shown, read = page.evaluate_script(<<~JS, content)
          (function(markup){
            var editor = tinymce.get('unread');
            editor.setContent(markup);
            return [editor.getBody().textContent, editor.getContent().replace(/\\n/g, '')];
          })(arguments[0])
        JS

        expect(shown).to include('yes')
        expect(read).to eq(content)
      end

      # A browser reads the content after the start tag of an element with raw text as text of that
      # element. Without the end tag of that element, the tag takes the rest of the content, and
      # the content gets the end tag.
      it 'gives back such a start tag of a text area with the content after it and the end tag' do
        content = '<p>a @@b<textarea [w] y>t</p><p>d</p>'
        first = through_the_text_editor(content, id: 'unread')

        expect(first.delete("\n")).to eq("#{content}</textarea></p>")
        expect(through_the_text_editor(first, id: 'unread')).to eq(first)
      end

      # The editor gets an element for such a start tag, so the end tag of that element stays.
      it 'gives back such a start tag and the end tag of its element as they were written' do
        content = '<p>a @@b<b [w]>bold</b> c</p><p>d</p>'

        expect(through_the_text_editor(content, id: 'unread').delete("\n")).to eq(content)
      end
    end

    # A match can also lie in markup whose start the content shows, outside a quoted attribute
    # value. The parser of the editor ends a tag at the comment of that match, and the editor
    # drops the match with that tag. It reads other such markup as text. Thus that markup is a
    # protected part too.
    context 'with a match in markup that the editor does not read' do
      before do
        set_up_text_editors(%w[shown], <<~JS)
          cama_get_tinymce_settings({selector: selector, protect: [/@@\\w+<[!?\\/]?/g, /\\[\\w+\\]/g]})
        JS
      end

      [
        '<p>a <img [w] src="x.png"> c</p>',
        '<p>a <br [w]> c</p>',
        '<p>a <x y="1" [w] z=\'>\' q> c</p>',
        '<p>a <!x [w] y> c</p><p>d</p>',
        '<p>a <?x [w] y> c</p><p>d</p>',
        '<p>a </x y [w]> c</p><p>d</p>',
        '<p>a <textarea [w]>t</textarea> c</p>',
        '<p>a <style [w]>.x{}</style> c</p>',
        # A browser reads no tag in a comment with no "<!--", in the markup from "<?" or in an end tag.
        # The editor reads a tag there, so that markup counts from its own start.
        '<p>a <!x <b [w]> c</p><p>d</p>',
        '<p>a <?x <b [w]> c</p><p>d</p>',
        '<p>a </x <b [w]> c</p><p>d</p>'
      ].each do |content|
        it "gives back the markup of #{content} as it was written" do
          expect(through_the_text_editor(content, id: 'shown').delete("\n")).to eq(content)
        end
      end

      # A browser reads the content after the start of markup that nothing ends as that markup, to
      # the end of the content. The editor reads tags there, and drops a match that it reads in
      # such a tag.
      [
        '<p>a <b [w] c',
        '<p>a <b [w] y="</p><p>d</p>',
        '<p>a <b c="</p><p><i [w]>d</i></p>',
        '<p>@@b<text y="</p><p><textarea [w]></textarea></p>'
      ].each do |content|
        it "gives back the markup that nothing ends of #{content}, also at a second save" do
          first = through_the_text_editor(content, id: 'shown')

          expect(first.delete("\n")).to eq(content)
          expect(through_the_text_editor(first, id: 'shown')).to eq(first)
        end
      end

      # The editor drops a tag of an element that its schema does not hold. Such a tag can hold the
      # ">" that ends the markup for a browser. The markup is then a protected part up to that ">".
      it 'gives back markup whose ">" is in a tag that the editor drops as it was written' do
        content = '<p>a @@b<x [w] <my-tag>t</p>'

        expect(through_the_text_editor(content, id: 'shown').delete("\n")).to eq(content)
      end
    end

    # A match of code can lie in a tag, outside a quoted attribute value. Such a match holds a ">",
    # and a browser ends the tag there. The match is code of the page, so the tag goes on to its own
    # ">". The editor gets an element for that tag, and a read writes the tag as it was written.
    context 'with code in a tag, outside a quoted attribute value' do
      before do
        set_up_text_editors(%w[code], <<~JS)
          cama_get_tinymce_settings({selector: selector, protect: [/<%[\\s\\S]*?%>/g, /\\{\\{[\\s\\S]*?\\}\\}/g]})
        JS
      end

      [
        '<div <%= attrs %>>t</div>',
        '<div class="k" <%= attrs %>>t</div>',
        '<p>a <a <%= attrs %> href="u">x</a> c</p>',
        '<p>a <b <% if a > 1 %>class="k"<% end %>>bold</b> c</p>',
        '<p data-x=<%= a %>>c</p>',
        '<p>a <img <%= attrs %> src="x.png" /> c</p>',
        '<ul><li <%= li %>>one</li><li>two</li></ul>',
        '<p>a <b {{ a > b }}>bold</b> c</p>',
        # The code can follow a name with no white space.
        '<p>a <i x<% y %>>d</i> c</p>'
      ].each do |content|
        it "gives back the tag of #{content} as it was written, also at a second save" do
          first = through_the_text_editor(content, id: 'code')

          expect(first.delete("\n")).to eq(content)
          expect(through_the_text_editor(first, id: 'code')).to eq(first)
        end
      end

      # The code can hold a ">" or a quote. A change of the element in the editor goes into the tag
      # around that code.
      it 'gives back the code of such a tag with a changed and a new attribute' do
        changed = page.evaluate_script(<<~JS, '<div <%= a > "b" %> class="k">t</div>')
          (function(markup){
            var editor = tinymce.get('code'), body = editor.getBody();
            editor.setContent(markup);
            editor.dom.setAttrib(body.querySelector('div'), 'class', 'm');
            editor.dom.setAttrib(body.querySelector('div'), 'title', 't');
            return editor.getContent();
          })(arguments[0])
        JS

        expect(changed.delete("\n")).to eq('<div <%= a > "b" %> class="m" title="t">t</div>')
      end

      it 'shows the element of such a tag in the editor' do
        elements = page.evaluate_script(<<~JS, '<div <%= attrs %> class="k">t</div>')
          (function(markup){
            var editor = tinymce.get('code');
            editor.setContent(markup);
            return editor.getBody().querySelectorAll('div.k').length;
          })(arguments[0])
        JS

        expect(elements).to eq(1)
      end
    end

    # The editor gets an element in the place of a start tag that it does not read, when its schema
    # holds that element. The end tag of the content then ends that element, and a read writes the
    # tag as it was written.
    context 'with a start tag that the editor does not read, of an element that the editor keeps' do
      before do
        set_up_text_editors(%w[element], <<~JS)
          cama_get_tinymce_settings({selector: selector, protect: [/@@\\w+<[!?\\/]?/g, /\\[\\w+\\]/g]})
        JS
      end

      [
        '<p>a <b [w]>bold</b> c</p>',
        '<p>a @@b<b [w]>bold</b> c</p>',
        '<p>a <a href="u" [w]>link</a> c</p>',
        '<p [w]>text</p><p>d</p>',
        '<div [w] class="k"><p>t</p></div><p>d</p>',
        '<ul><li [w]>one</li><li>two</li></ul>',
        '<p>a <span [w] class="icon"></span> c</p>',
        '<p>a <B [w]>bold</B> c</p>',
        # A match can end with the "<" of a start tag that the editor reads. The editor removes an
        # empty element, and the "<" of the match would go with it. Thus such a tag is a kept tag too.
        '<p>a @@b<em></em> c</p>',
        '<p>a @@b<em> </em> c</p>',
        '<p>a @@b<em></em>@@c<em></em> c</p>',
        # A browser reads the content after the start of a tag that nothing ends as that tag. The
        # editor does not keep such a tag right after its match, so both are an open part.
        '<p>t</p>@@b<a href="x<p>d</p>',
        '@@b<div class="k<p>[w]</p>'
      ].each do |content|
        it "gives back the tag and the end tag of #{content} as they were written, also at a second save" do
          first = through_the_text_editor(content, id: 'element')

          expect(first.delete("\n")).to eq(content)
          expect(through_the_text_editor(first, id: 'element')).to eq(first)
        end
      end

      it 'shows the element of that start tag in the editor' do
        elements = page.evaluate_script(<<~JS, '<p>a <b [w]>bold</b> c</p>')
          (function(markup){
            var editor = tinymce.get('element');
            editor.setContent(markup);
            return editor.getBody().querySelectorAll('strong, b').length;
          })(arguments[0])
        JS

        expect(elements).to eq(1)
      end

      # The editor moves a list item out of a paragraph, and it drops a table cell outside a table. It
      # also writes a line break before the tag of some elements, for example a paragraph. That line
      # break would come between the match and the tag. A tag of an element with raw text is one
      # protected part with the text and the end tag of that element.
      [
        ['<p>a @@b<li>x</li> c</p>', '@@b<li>x</li>'],
        ['<p>t</p>@@b<td>x</td>', '@@b<td>'],
        ['@@b<p>text</p><p>d</p>', '@@b<p>text</p>'],
        ['<ul>@@b<li>one</li><li>two</li></ul>', '<ul>@@b<li>one</li>'],
        ['<table><tbody><tr>@@b<td>x</td></tr></tbody></table>', '<tr>@@b<td>x</td></tr>'],
        ['<p>t</p>@@b<style>.k{}</style><p>d</p>', '@@b<style>.k{}</style>'],
        ['<p>t</p>@@b<textarea>t</textarea><p>d</p>', '@@b<textarea>t</textarea>']
      ].each do |content, kept|
        it "gives back the match right before the tag in #{content}, also at a second save" do
          first = through_the_text_editor(content, id: 'element')

          expect(first).to include(kept)
          expect(through_the_text_editor(first, id: 'element')).to eq(first)
        end
      end

      # The editor reads a comment from a "<!--" to the next "-->". A browser reads no comment at a
      # "<!--" in a tag. The comment of a match after that "<!--" would end the comment of the editor,
      # and the match would come back as the text of a protect comment.
      it 'gives back a match after a "<!--" in a tag whose "<" a match holds, and no text of a protect comment' do
        content = '@@b<textarea y="<!-- [w]'
        first = through_the_text_editor(content, id: 'element')

        expect(first).not_to include('mce:protected')
        expect(first.scan(/@@b<|\[w\]/).size).to eq(2)
        expect(through_the_text_editor(first, id: 'element')).to eq(first)
      end

      # The editor drops an end tag that no start tag has. The match and that tag are one protected part.
      it 'gives back a match that ends with the start of an end tag that the editor drops' do
        content = '<p>a @@b</em> c</p>'

        expect(through_the_text_editor(content, id: 'element').delete("\n")).to eq(content)
      end

      # The author can change the element of a kept tag in the editor. A read writes each changed
      # attribute and a changed name into the tag as it was written, and keeps the match.
      [
        ['<p>a <a href="u" [w]>link</a> c</p>', 'a changed link address',
         %(editor.dom.setAttrib(body.querySelector("a"), "href", "v?a=1&b=2");),
         '<p>a <a href="v?a=1&amp;b=2" [w]>link</a> c</p>'],
        ['<p>a <b [w] class="k">bold</b> c</p>', 'a removed class',
         %(editor.dom.setAttrib(body.querySelector("strong, b"), "class", null);),
         '<p>a <b [w]>bold</b> c</p>'],
        ['<p>a <B [w] CLASS=k>bold</B> c</p>', 'a new title',
         %(editor.dom.setAttrib(body.querySelector("strong, b"), "title", "t");),
         '<p>a <B [w] CLASS=k title="t">bold</B> c</p>'],
        ['<p>a <img [w] src="x.png" /> c</p>', 'a new attribute before the slash',
         %(editor.dom.setAttrib(body.querySelector("img"), "alt", "pic");),
         '<p>a <img [w] src="x.png" alt="pic" /> c</p>'],
        ['<p [w]>text</p><p>d</p>', 'a changed block format',
         %(editor.selection.select(body.querySelector("p"), true); editor.execCommand("FormatBlock", false, "h2");),
         '<h2 [w]>text</h2><p>d</p>'],
        ['<p [w]>text</p><p>d</p>', 'an alignment',
         %(editor.selection.select(body.querySelector("p"), true); editor.execCommand("JustifyCenter");),
         '<p [w] style="text-align: center;">text</p><p>d</p>'],
        ['<p>a @@b<em></em> c</p>', 'a class on an empty element',
         %(editor.dom.setAttrib(body.querySelector("em"), "class", "z");),
         '<p>a @@b<em class="z"></em> c</p>']
      ].each do |content, name, change, changed|
        it "gives back the tag of #{content} with #{name}, also at a second save" do
          first = page.evaluate_script(<<~JS, content)
            (function(markup){
              var editor = tinymce.get('element'), body = editor.getBody();
              editor.setContent(markup);
              #{change}
              return editor.getContent();
            })(arguments[0])
          JS

          expect(first.delete("\n")).to eq(changed)
          expect(through_the_text_editor(first, id: 'element')).to eq(first)
        end
      end

      # The editor repairs content that is not well formed, and a read writes a kept tag as it was
      # written. A read gives the content that the next write and read give back, so that a second
      # save changes nothing.
      [
        '<li [w]><p><li [w]>',
        '<ul>"<b [w]><span [w]><b><p [w]>',
        '@@b<</x><a href="u" [w]>@@b<b [w]><a href="u" [w]>text <i>[w]'
      ].each do |content|
        it "gives each match and the same content at the second save of #{content}" do
          first = through_the_text_editor(content, id: 'element')

          expect(first.scan(/@@b<|\[w\]/).size).to eq(content.scan(/@@b<|\[w\]/).size)
          expect(through_the_text_editor(first, id: 'element')).to eq(first)
        end
      end

      # An attribute of a kept tag can hold a match in its value. The element of the editor gets that
      # attribute, with the match as a comment of the protect setting. A change of the value keeps
      # each match that the new value still holds, as it was written.
      it 'gives back a match in the value of an attribute that the editor changed' do
        changed = page.evaluate_script(<<~JS, '<p>a <a [w] href="/p?x=[w]&y=1" class="k [w]">link</a> c</p>')
          (function(markup){
            var editor = tinymce.get('element');
            editor.setContent(markup);
            var link = editor.getBody().querySelector('a');
            editor.dom.setAttrib(link, 'class', link.getAttribute('class') + ' m');
            return [editor.getBody().querySelectorAll('a[href]').length, editor.getContent()];
          })(arguments[0])
        JS

        expect(changed).to eq([1, '<p>a <a [w] href="/p?x=[w]&y=1" class="k [w] m">link</a> c</p>'])
        expect(through_the_text_editor(changed[1], id: 'element')).to eq(changed[1])
      end

      # The schema of the editor does not hold each element. The tag of such an element stays a
      # protected part, and so does the end tag that the editor would drop.
      ['<p>a <x [w] y>t</x> c</p>', '<p>a @@b<x <!-- n [w] > c</x> e</p>'].each do |content|
        it "gives back the tag and the end tag of the element that the editor does not keep of #{content}" do
          expect(through_the_text_editor(content, id: 'element').delete("\n")).to eq(content)
        end
      end

      # The editor makes two elements of a start tag where it repairs the content. The tag then
      # stays a protected part, so that a read writes the tag and its match only one time.
      it 'gives back the match of a start tag only one time when the editor repairs the content' do
        first = through_the_text_editor('<p>a <b [w]>x<ul><li>y</li></ul>z</b> c</p>', id: 'element')
        second = through_the_text_editor(first, id: 'element')

        expect([first.scan('[w]').size, second.scan('[w]').size]).to eq([1, 1])
      end
    end

    # The text of a protect comment in the content can end a comment before the end tag. That text
    # has the last ">" before the end tag.
    it 'gives back a "<!--" in an end tag after the text of a protect comment as it was written' do
      content = '<p>a <!-- q <!--mce:protected %3C%25%20x%20%25%3E--></x <!-- > b</p><!-- n <% y %> --><p>c</p>'

      expect(through_the_text_editor(content).delete("\n")).to eq(content)
    end

    # The match holds the ">" or the "->" that ends the empty comment.
    ['>', '->'].each do |piece|
      it "gives back an empty comment that ends at the \"#{piece}\" at the start of a match as it was written" do
        set_up_text_editors(%w[pieces], "cama_get_tinymce_settings({selector: selector, protect: [/#{piece}@@\\w+/g]})")
        content = "<p>a <!--#{piece}@@a b</p><p>c</p>"

        expect(through_the_text_editor(content, id: 'pieces').delete("\n")).to eq(content)
      end
    end

    it 'gives back the comment as it was written' do
      content = '<p>a</p><!-- note <% x %> --><p>b</p>'

      expect(through_the_text_editor(content).delete("\n")).to eq(content)
    end

    # A browser can start a comment at a "<!--" in a match, when the match does not close that comment.
    # The editor keeps that comment only when the content after the match ends it.
    it 'gives back a comment that starts in a part as it was written' do
      content = '<p>a <% x <!-- y %> --> b</p><p>c</p>'

      expect(through_the_text_editor(content).delete("\n")).to eq(content)
    end

    # Without that end, the match is code for the editor, for example a string with "<!--". An end
    # in a later match does not count, nor the end of a comment that starts in the content.
    {
      '<p>a <%= "<!--" %> b</p><p>c</p>' => 'a  bc',
      '<p>a</p><% x <!-- y %><p>b</p>' => 'ab',
      '<p>a <%= "<!--" %> b</p><p>c <%= "-->" %> d</p>' => 'a  bc  d',
      '<p>a <%= "<!--" %> b</p><!-- c --><p>d</p>' => 'a  bd'
    }.each do |content, text|
      it "gives back #{content} as it was written, and shows the text after the match" do
        answer = page.evaluate_script(<<~JS, content)
          (function(markup){
            var editor = tinymce.get('protected');
            editor.setContent(markup);
            return [editor.getBody().textContent, editor.getContent().replace(/\\n/g, '')];
          })(arguments[0])
        JS

        expect(answer).to eq([text, content])
      end
    end

    # The text of a protect comment in a later match is an end in a match too, also when the content
    # has another end after that match.
    it 'shows the text after a match with a "<!--" when the first end is a protect comment text in a later match' do
      content = '<p>a <%= "<!--" %> b <% c <!--mce:protected %3C%25%20x%20%25%3E--> d %> e --> f</p><p>g</p>'
      answer = page.evaluate_script(<<~JS, content)
        (function(markup){
          var editor = tinymce.get('protected');
          editor.setContent(markup);
          return [editor.getBody().textContent, editor.getContent().replace(/\\n/g, '')];
        })(arguments[0])
      JS

      expect(answer).to eq(['a  b  e --> fg', content.sub(' --> f', ' --&gt; f')])
    end

    # A "<" of the content before that end can start a tag. A kept comment hides that tag from the
    # editor, and the save then loses or adds a closing tag. Thus the match is code there too, and
    # the editor writes a "-->" in text as "--&gt;".
    {
      '<p>a <%= "<!--" %> b</p><script>var s = "-->";</script><p>c</p>' =>
        '<p>a <%= "<!--" %> b</p><script>var s = "-->";</script><p>c</p>',
      '<p>a <%= "<!--" %> b</p><div><p>c --> d</p></div><p>e</p>' =>
        '<p>a <%= "<!--" %> b</p><div><p>c --&gt; d</p></div><p>e</p>',
      '<p>a <%= "<!--" %> b</p><p><textarea>x --> y</textarea></p><p>c</p>' =>
        '<p>a <%= "<!--" %> b</p><p><textarea>x --&gt; y</textarea></p><p>c</p>'
    }.each do |content, answer|
      it "keeps each tag of #{content}" do
        expect(through_the_text_editor(content).delete("\n")).to eq(answer)
      end
    end

    # A "<" in a later match is no "<" of the content. Thus the comment can hold that match.
    it 'gives back a comment that starts in a match and holds a later match as it was written' do
      content = '<p>a <% x <!-- y %> <% z %> --> b</p><p>c</p>'

      expect(through_the_text_editor(content).delete("\n")).to eq(content)
    end

    # The "<!--" of such a match starts no comment, so a comment of the content after the match
    # stays a comment.
    it 'gives back a comment with a match after a match that is code as it was written' do
      content = '<p>a <%= "<!--" %> b</p><!-- n <% y %> --><p>c</p>'

      expect(through_the_text_editor(content).delete("\n")).to eq(content)
    end

    it 'gives back a comment that ends in a match after a match that is code as it was written' do
      content = '<p>a <%= "<!--" %> b</p><p>c <!-- n <% x --> y %> d</p>'

      expect(through_the_text_editor(content).delete("\n")).to eq(content)
    end

    it 'gives back a part that closes its own comment as it was written' do
      content = '<p>a <% x <!-- y --> %> b</p><p>c</p>'

      expect(through_the_text_editor(content).delete("\n")).to eq(content)
    end

    # A match can end with the first characters of a "<!--". A browser starts the comment there, and
    # the protected part starts with the match.
    ['<', '<!', '<!-'].each do |piece|
      it "gives back a comment whose \"<!--\" starts with the \"#{piece}\" at the end of a match as it was written" do
        set_up_text_editors(%w[pieces], "cama_get_tinymce_settings({selector: selector, protect: [/@@\\w+#{piece}/g]})")
        content = '<p>x @@a<!-- n --> y</p><p>c</p>'

        expect(through_the_text_editor(content, id: 'pieces').delete("\n")).to eq(content)
      end
    end

    it 'gives back a comment with a match whose "<!--" starts at the end of a match as it was written' do
      set_up_text_editors(%w[pieces], 'cama_get_tinymce_settings({selector: selector, protect: [/@@\\w+</g]})')
      content = '<p>x @@a<!-- n @@b< --> y</p><p>c</p>'

      expect(through_the_text_editor(content, id: 'pieces').delete("\n")).to eq(content)
    end

    # The match holds the "<" of that "<!--", so a tag before the end of the comment makes the match
    # code. The editor writes the "-->" after that tag as "--&gt;".
    it 'keeps the tag after a "<!--" that starts with the "<" at the end of a match' do
      set_up_text_editors(%w[pieces], 'cama_get_tinymce_settings({selector: selector, protect: [/@@\\w+</g]})')
      answer = through_the_text_editor('<p>x @@a<!-- <strong>n</strong> --> y</p><p>c</p>', id: 'pieces')

      expect(answer.delete("\n")).to eq('<p>x @@a<!-- <strong>n</strong> --&gt; y</p><p>c</p>')
    end

    # A browser ends "<!-->" and "<!--->" at once, so the comment after it is a comment of its own.
    # The protected part is the match and that empty comment.
    ['<', '<!', '<!-', '<!--'].product(['<!-->', '<!--->']).each do |piece, empty|
      it "gives back a \"#{empty}\" that starts with the \"#{piece}\" at the end of a match as it was written" do
        set_up_text_editors(%w[pieces], "cama_get_tinymce_settings({selector: selector, protect: [/@@\\w+#{piece}/g]})")
        content = "<p>x @@a#{empty} y</p><!-- m @@b#{piece} --><p>c</p>"

        expect(through_the_text_editor(content, id: 'pieces').delete("\n")).to eq(content)
      end
    end

    # A match can also start with the last characters of a "<!--".
    ['!--', '--', '-'].each do |piece|
      it "gives back a comment whose \"<!--\" ends with the \"#{piece}\" at the start of a match as it was written" do
        set_up_text_editors(%w[pieces],
                            "cama_get_tinymce_settings({selector: selector, protect: [/#{piece}\\[\\w+\\]/g]})")
        content = '<p>a <!--[x] y --> b</p><p>c</p>'

        expect(through_the_text_editor(content, id: 'pieces').delete("\n")).to eq(content)
      end
    end

    # The content can hold the "<!" of that "<!--". Then the comment starts in the content. It needs
    # no end before the next "<", and a comment that nothing closes gets an end.
    ['--', '-'].each do |piece|
      it "gives back a comment whose \"<!--\" ends with the \"#{piece}\" of a match and that ends after a tag" do
        set_up_text_editors(%w[pieces],
                            "cama_get_tinymce_settings({selector: selector, protect: [/#{piece}\\[\\w+\\]/g]})")
        content = '<p>a <!--[x] y</p><p>b --> c</p><p>d</p>'

        expect(through_the_text_editor(content, id: 'pieces').delete("\n")).to eq(content)
      end

      it "adds \"-->\" to a comment whose \"<!--\" ends with the \"#{piece}\" of a match and that nothing closes" do
        set_up_text_editors(%w[pieces],
                            "cama_get_tinymce_settings({selector: selector, protect: [/#{piece}\\[\\w+\\]/g]})")
        answer = through_the_text_editor('<p>a <!--[x] y b</p><p>c</p>', id: 'pieces')

        expect(answer.delete("\n")).to eq('<p>a <!--[x] y b</p><p>c</p>--></p>')
      end
    end

    # The content can hold only the "<" of that "<!--". Then the match is code when the content does
    # not end the comment before the next "<". The editor writes that "<" as "&lt;".
    it 'gives back the "<" before a match that starts with "!--" as "&lt;" when nothing closes the comment' do
      set_up_text_editors(%w[pieces], 'cama_get_tinymce_settings({selector: selector, protect: [/!--\\[\\w+\\]/g]})')
      answer = through_the_text_editor('<p>a <!--[x] y b</p><p>c</p>', id: 'pieces')

      expect(answer.delete("\n")).to eq('<p>a &lt;!--[x] y b</p><p>c</p>')
    end

    it 'gives back the "<" before a match that starts with "!--" as "&lt;" when a tag comes before the end' do
      set_up_text_editors(%w[pieces], 'cama_get_tinymce_settings({selector: selector, protect: [/!--\\[\\w+\\]/g]})')
      answer = through_the_text_editor('<p>a <!--[x] <strong>y</strong> --> b</p><p>c</p>', id: 'pieces')

      expect(answer.delete("\n")).to eq('<p>a &lt;!--[x] <strong>y</strong> --&gt; b</p><p>c</p>')
    end

    # The text of a protect comment in the content can end a comment that starts in a match, as its
    # "-->" does. The "<" of that text does not count as a "<" of the content before the end.
    it 'gives back a comment that starts in a match and that a protect comment text ends as it was written' do
      content = '<p>a <% x <!-- y %> z <!--mce:protected %3C%25%20x%20%25%3E--> b</p><p>c</p>'

      expect(through_the_text_editor(content).delete("\n")).to eq(content)
    end

    # A tag of the content before that text makes the match code, as a tag before a "-->" does.
    it 'keeps the tag before a protect comment text after a match that holds a "<!--"' do
      content = '<p>a <% x <!-- y %> <strong>z</strong> <!--mce:protected %3C%25%20x%20%25%3E--> b</p><p>c</p>'

      expect(through_the_text_editor(content).delete("\n"))
        .to eq('<p>a <% x <!-- y %> <strong>z</strong> <% x %> b</p><p>c</p>')
    end

    ['!--', '--', '-'].each do |piece|
      it "gives back a comment that a protect comment text ends, with the \"#{piece}\" of its \"<!--\" in a match" do
        set_up_text_editors(%w[pieces],
                            "cama_get_tinymce_settings({selector: selector, protect: [/#{piece}\\[\\w+\\]/g]})")
        content = '<p>a <!--[x] y <!--mce:protected %3C%25%20x%20%25%3E--> b</p><p>c</p>'

        expect(through_the_text_editor(content, id: 'pieces').delete("\n")).to eq(content)
      end
    end

    # With the "<!" in the content, the comment starts in the content, and can hold a tag.
    it 'gives back a comment with a tag whose "<!--" ends in a match and that a protect comment text ends' do
      set_up_text_editors(%w[pieces], 'cama_get_tinymce_settings({selector: selector, protect: [/--\\[\\w+\\]/g]})')
      content = '<p>a <!--[x] <strong>y</strong> <!--mce:protected %3C%25%20x%20%25%3E--> b</p><p>c</p>'

      expect(through_the_text_editor(content, id: 'pieces').delete("\n")).to eq(content)
    end

    it 'gives back a comment whose "<!--" starts at the end of a match and that a protect comment text ends' do
      set_up_text_editors(%w[pieces], 'cama_get_tinymce_settings({selector: selector, protect: [/@@\\w+</g]})')
      content = '<p>x @@a<!-- n <!--mce:protected %3C%25%20x%20%25%3E--> y</p><p>c</p>'

      expect(through_the_text_editor(content, id: 'pieces').delete("\n")).to eq(content)
    end

    # The text of a protect comment in the match ends that comment too, as a "-->" in the match does.
    ['!--', '--', '-'].each do |piece|
      it "gives back a comment that a protect comment text ends in the match with the \"#{piece}\" of its \"<!--\"" do
        set_up_text_editors(%w[pieces], <<~JS)
          cama_get_tinymce_settings({selector: selector, protect: [/#{piece}\\[\\w+\\][\\s\\S]*?@@/g]})
        JS
        content = '<p>a <!--[x] <!--mce:protected %3C%25%20x%20%25%3E--> @@ b</p><p>c</p>'

        expect(through_the_text_editor(content, id: 'pieces').delete("\n")).to eq(content)
      end
    end

    # A match can hold a comment that such a text ends, and a "<!--" after it. The comment that
    # starts at that "<!--" ends after the match.
    it 'gives back a comment that starts in a match after a comment that a protect comment text ends there' do
      content = '<p>a <% p <!-- b <!--mce:protected %3C%25%20x%20%25%3E--> c <!-- d %> e --> f</p><p>g</p>'

      expect(through_the_text_editor(content).delete("\n")).to eq(content)
    end

    it 'gives back a comment that starts before a match and ends in it as it was written' do
      set_up_text_editors(%w[pieces], 'cama_get_tinymce_settings({selector: selector, protect: [/--\\[\\w+\\] -->/g]})')
      content = '<p>a <!--[x] --> b</p><p>c</p>'

      expect(through_the_text_editor(content, id: 'pieces').delete("\n")).to eq(content)
    end

    # A browser reads a "<" before "<%" as text, so the comment after that match is a comment. The
    # editor writes that "<" as "&lt;".
    it 'gives back a comment with a match after a match that follows a "<" as it was written' do
      answer = through_the_text_editor('<p>x <<% y %> <!-- n <% z %> --></p><p>c</p>')

      expect(answer.delete("\n")).to eq('<p>x &lt;<% y %> <!-- n <% z %> --></p><p>c</p>')
    end

    it 'gives back a comment that starts at the start of a match that follows a "<" as it was written' do
      set_up_text_editors(%w[pieces], 'cama_get_tinymce_settings({selector: selector, protect: [/--\\[\\w+\\]/g]})')
      answer = through_the_text_editor('<p>x <<!--[a] y --></p><p>c</p>', id: 'pieces')

      expect(answer.delete("\n")).to eq('<p>x &lt;<!--[a] y --></p><p>c</p>')
    end

    # The form of the protect comment with "&lt;" and "&gt;" is text for a browser, also after a "<".
    # Thus the comment after that text is a comment.
    it 'gives back a comment with a match after a "<" and a protect comment text with "&lt;" as it was written' do
      answer = through_the_text_editor('<p>a <&lt;!--mce:protected %3C--&gt; <!-- n <% y %> --> b</p><p>c</p>')

      expect(answer.delete("\n")).to eq('<p>a &lt;&lt;!--mce:protected %3C--&gt; <!-- n <% y %> --> b</p><p>c</p>')
    end

    # Two matches can share a "<!--". The protected part starts with the first match.
    [['<', '!--'], ['<!', '--'], ['<!-', '-']].each do |first, second|
      it "gives back a comment whose \"<!--\" is the \"#{first}\" of a match and the \"#{second}\" of the next match" do
        set_up_text_editors(%w[shared], <<~JS)
          cama_get_tinymce_settings({selector: selector, protect: [/@@\\w+#{first}/g, /#{second}\\[\\w+\\]/g]})
        JS
        content = '<p>x @@a<!--[x] y --> z</p><p>c</p>'

        expect(through_the_text_editor(content, id: 'shared').delete("\n")).to eq(content)
      end
    end

    # A match can hold only a part of the end of a comment. The protected part is the comment and
    # the match.
    [['-', '-->'], ['--', '-->'], ['-', '--!>'], ['--', '--!>'], ['--!', '--!>']].each do |piece, closing|
      it "gives back a comment whose \"#{closing}\" starts with the \"#{piece}\" at the end of a match" do
        set_up_text_editors(%w[ends], "cama_get_tinymce_settings({selector: selector, protect: [/@@\\w+#{piece}/g]})")
        content = "<p>a</p><!-- n @@a#{closing}<p>b</p>"

        expect(through_the_text_editor(content, id: 'ends').delete("\n")).to eq(content)
      end
    end

    [['>', '-->'], ['->', '-->'], ['>', '--!>'], ['!>', '--!>'], ['-!>', '--!>']].each do |piece, closing|
      it "gives back a comment whose \"#{closing}\" ends with the \"#{piece}\" at the start of a match" do
        set_up_text_editors(%w[ends], "cama_get_tinymce_settings({selector: selector, protect: [/#{piece}@@\\w+/g]})")
        content = "<p>a</p><!-- n #{closing}@@a<p>b</p>"

        expect(through_the_text_editor(content, id: 'ends').delete("\n")).to eq(content)
      end
    end

    it 'gives back a comment whose "-->" two matches share as it was written' do
      set_up_text_editors(%w[ends],
                          'cama_get_tinymce_settings({selector: selector, protect: [/@@\\w+-/g, /->\\[\\w+\\]/g]})')
      content = '<p>a</p><!-- n @@a-->[x]<p>b</p>'

      expect(through_the_text_editor(content, id: 'ends').delete("\n")).to eq(content)
    end

    # A browser ends "<!--->" at once. The first match holds the "<!---" of that comment, and the
    # next match holds its ">". That match also starts the comment after it.
    it 'gives back the ">" of an empty comment at the start of a match that starts a comment' do
      set_up_text_editors(%w[ends], <<~JS)
        cama_get_tinymce_settings({selector: selector, protect: [/@@\\w+<!---/g, />@@\\w+<!--/g]})
      JS
      content = '<p>@@a<!--->@@b<!-- y --></p><p>c</p>'

      expect(through_the_text_editor(content, id: 'ends').delete("\n")).to eq(content)
    end

    # The editor keeps "@@b<!-- k -->" as one part, and a marker of letters takes its place. Those
    # letters and the "<" of the next comment do not make "@@a" a match.
    it 'gives back a comment after a kept comment that follows the start of a match as it was written' do
      set_up_text_editors(%w[ends], 'cama_get_tinymce_settings({selector: selector, protect: [/@@\\w+</g]})')
      content = '<p>@@a@@b<!-- k --><!-- j --> d</p><p>c</p>'

      expect(through_the_text_editor(content, id: 'ends').delete("\n")).to eq(content)
    end

    # A browser reads a comment from the "<!" of the first match to the ">" of the next match. The
    # first match hides that "<!", so the next match stays one part, with its "<!--".
    it 'gives back a comment after a match that ends a comment whose "<!" a match holds as it was written' do
      set_up_text_editors(%w[ends], <<~JS)
        cama_get_tinymce_settings({selector: selector, protect: [/@@\\w+<!/g, /<%[\\s\\S]*?%>/g]})
      JS
      content = '<p>@@b<!<% a <!-- b %> q <!-- n <% z %> --> d</p><p>c</p>'

      expect(through_the_text_editor(content, id: 'ends').delete("\n")).to eq(content)
    end

    # The editor gets a match as one comment, so it reads no doctype in the text of the match. The
    # match holds the ">" that ends the markup before it.
    ['<!x', '<?x', '</x y'].each do |start|
      it "gives back a match with a \"<!DOCTYPE\" that ends a \"#{start}\" as it was written" do
        answer = through_the_text_editor("<p>a #{start} <% t(\"<!DOCTYPE html>\") %> b</p><p>c</p>")

        expect(answer.delete("\n")).to eq("<p>a #{start.sub('<', '&lt;')} <% t(\"<!DOCTYPE html>\") %> b</p><p>c</p>")
      end
    end

    # The first match hides the "<!" of a comment, and the next match holds the ">" that ends it.
    # The "<!x" before that ">" is text of the next match, and starts no markup for the editor.
    it 'gives back a match with a "<!x" and a "<!--" that ends a comment whose "<!" a match holds' do
      set_up_text_editors(%w[ends], <<~JS)
        cama_get_tinymce_settings({selector: selector, protect: [/@@\\w+<!/g, /<%[\\s\\S]*?%>/g]})
      JS
      content = '<p>@@b<!<% <!x <!----> q %> d</p><p>c</p>'

      expect(through_the_text_editor(content, id: 'ends').delete("\n")).to eq(content)
    end

    # The first match hides the "<!" of a comment, so the copy shows the next match up to its "-->".
    # The ">" before that "-->" ends the doctype or the end tag in the text of that match. The
    # protected part then goes on to the end of the match.
    {
      '<p>@@b<!<!DOCTYPE y [w] <% a > b --> c %> d</p><p>e</p>' =>
        '<p>@@b<!<!DOCTYPE y [w] <% a > b --> c %> d</p><p>e</p>',
      '<p>@@b<! q </x y="<!-- [w] <% a > b --> c %> d" > e</p><p>f</p>' =>
        '<p>@@b<! q </x y="<!-- [w] <% a > b --> c %> d" &gt; e</p><p>f</p>'
    }.each do |content, read|
      it "gives back the match that ends the markup of #{content} as it was written" do
        set_up_text_editors(%w[ends], <<~JS)
          cama_get_tinymce_settings({selector: selector, protect: [/@@\\w+<!/g, /<%[\\s\\S]*?%>/g, /\\[\\w+\\]/g]})
        JS

        expect(through_the_text_editor(content, id: 'ends').delete("\n")).to eq(read)
      end
    end

    # An empty comment in that text of a match is no protected part. The pattern of this match
    # cannot read the character that takes the place of a part.
    it 'gives back a match with an empty comment that ends a comment whose "<!" a match holds' do
      set_up_text_editors(%w[ends], <<~JS)
        cama_get_tinymce_settings({selector: selector, protect: [/@@\\w+<!/g, /\\{\\{[\\w >!<-]*\\}\\}/g]})
      JS
      content = '<p>@@b<!{{a > <!--> b --> c}} d</p><p>e</p>'

      expect(through_the_text_editor(content, id: 'ends').delete("\n")).to eq(content)
    end

    # A match can hold the start of markup with a "<!--". The content as it was written shows that
    # start, and the protected part starts at that match.
    ['<!x', '<?x', '</ y', '</x y', '<!doctype y'].each do |start|
      it "gives back a \"<!--\" in the markup from \"#{start}\" whose start a match holds as it was written" do
        set_up_text_editors(%w[ends], <<~JS)
          cama_get_tinymce_settings({selector: selector, protect: [/@@\\w+<[!?\\/]/g, /\\[\\w+\\]/g]})
        JS
        content = "<p>a @@b#{start} <!-- [w] > c</p><p>d</p>"

        expect(through_the_text_editor(content, id: 'ends').delete("\n")).to eq(content)
      end
    end

    # A later match can hold the ">" that ends markup whose start a match holds. The protected part
    # ends at that match, and a comment after it comes back as it was written. A comment that
    # nothing closes gets its end. A match can also hold the "<" of a start tag with a "<!--".
    {
      '<p>a @@b<!x <!-- n <% z > w %> c</p><p>d</p>' =>
        '<p>a @@b<!x <!-- n <% z > w %> c</p><p>d</p>',
      '<p>a @@b<?x <!-- n <% z %><!--?x </p><p><!-- k [w] --> b</p><p>c</p>' =>
        '<p>a @@b<?x <!-- n <% z %><!--?x </p><p><!-- k [w] --> b</p><p>c</p>',
      '<p>a @@b<!x <!-- n <% z %><!-- ><% z > w %><!-- n <% z %> b</p><p>c</p>' =>
        '<p>a @@b<!x <!-- n <% z %><!-- ><% z > w %><!-- n <% z %> b</p><p>c</p>--></p>',
      '<p>a @@b<x <!-- n [w] > c</p><p>d</p>' =>
        '<p>a @@b<x <!-- n [w] > c</p><p>d</p>'
    }.each do |content, read|
      it "gives back the markup whose start a match holds of #{content}" do
        set_up_text_editors(%w[ends], <<~JS)
          cama_get_tinymce_settings({selector: selector, protect: [/@@\\w+<[!?\\/]?/g, /<%[\\s\\S]*?%>/g, /\\[\\w+\\]/g]})
        JS

        expect(through_the_text_editor(content, id: 'ends').delete("\n")).to eq(read)
      end
    end

    # A match with a "<!--" that is code leaves a comment open for a browser. Markup in that comment
    # needs no end, so it comes back with no ">".
    ['</x <!-- [w]', '</x y="<!-- [w]', '<!x <!-- [w]', '<!DOCTYPE [w]'].each do |markup|
      it "gives back #{markup} that nothing ends in a comment that a match leaves open as it was written" do
        set_up_text_editors(%w[both], <<~JS)
          cama_get_tinymce_settings({selector: selector, protect: [/<%[\\s\\S]*?%>/g, /\\[\\w+\\]/g]})
        JS
        content = "<p>a <%= \"<!--\" %> b</p><p>c</p>#{markup}"

        expect(through_the_text_editor(content, id: 'both').delete("\n")).to eq(content)
      end
    end

    # The copy hides the start of markup that a match holds. DOMParser then reads a "<!--" of that
    # markup as the start of a comment. A second read of the copy shows that start.
    it 'gives back a comment with a match after markup with a "<!--" whose start a match holds' do
      set_up_text_editors(%w[ends], <<~JS)
        cama_get_tinymce_settings({selector: selector, protect: [/@@\\w+<[!?\\/]/g, /<%[\\s\\S]*?%>/g]})
      JS
      content = '<p>a @@b<!x <!-- > c</p><!-- n <% y %> --><p>d</p>'

      expect(through_the_text_editor(content, id: 'ends').delete("\n")).to eq(content)
    end

    # In a template after a col element, a browser drops text, and it still reads markup there.
    # The second read shows the start of markup that a match holds there too.
    it 'gives back a comment with a match after markup whose start a match holds, in a template with a col element' do
      set_up_text_editors(%w[ends], <<~JS)
        cama_get_tinymce_settings({selector: selector, protect: [/@@\\w+<[!?\\/]/g, /<%[\\s\\S]*?%>/g]})
      JS
      content = '<template><col>@@b<!x <!-- > c</template><!-- n <% y %> --><p>d</p>'

      expect(through_the_text_editor(content, id: 'ends')).to include('<!-- n <% y %> -->')
    end

    # A match can also hold the start of a tag with a "<!--". That start is the "</" of an end tag,
    # or the "<" of a start tag. The second read shows that start too. A later match can hold the
    # ">" that ends the tag.
    [
      '<p>a @@b</x y <!-- n [w] > c</p><!-- k <% y %> --><p>d</p>',
      '<p>a @@b<x <!-- n [w] > c</p><!-- k <% y %> --><p>d</p>',
      '<p>a @@b</x <!-- n <% z > w %> c</p><!-- k [w] --><p>d</p>',
      '<p>a @@b<x <!-- n <% z > w %> c</p><!-- k [w] --><p>d</p>'
    ].each do |content|
      it "gives back the comment after the tag whose start a match holds of #{content}" do
        set_up_text_editors(%w[ends], <<~JS)
          cama_get_tinymce_settings({selector: selector, protect: [/@@\\w+<[!?\\/]?/g, /<%[\\s\\S]*?%>/g, /\\[\\w+\\]/g]})
        JS

        expect(through_the_text_editor(content, id: 'ends').delete("\n")).to eq(content)
      end
    end

    # A browser reads the text from "<?" to the next ">" as one comment. A "<!--" in that text starts
    # no comment.
    context 'with a match that holds a "<!--" after "<?"' do
      before do
        set_up_text_editors(%w[php], <<~JS)
          cama_get_tinymce_settings({selector: selector, protect: [/<\\?php[\\s\\S]*?\\?>/g], media_filter_html: true})
        JS
      end

      it 'gives back a comment with a match after that match as it was written' do
        content = '<p><?php echo "<!--"; ?></p><!-- n <?php x ?> --><p>b</p>'

        expect(through_the_text_editor(content, id: 'php').delete("\n")).to eq(content)
      end

      # The first ">" of the match ends the comment of the "<?". The second "<!--" then starts a comment.
      it 'gives back a comment that starts at the second "<!--" of the match as it was written' do
        content = '<p><?php echo "<!-- a > b <!-- c"; ?> d --> e</p><p>f</p>'

        expect(through_the_text_editor(content, id: 'php').delete("\n")).to eq(content)
      end

      # The comment starts at "<!--!>". For a parser that starts a comment at the first "<!--", the
      # "--!>" there ends that comment, and the tag after it is a tag. At a read with no_events, the
      # text before the comment goes back as it was written, and the comment stays one comment.
      it 'gives back a comment that starts at a "<!--!>" in a video as one comment at a read with no_events' do
        markup = %(<p><video><source src="a.mp4"><?php echo "<!-- a > b <!--!> <b onclick='y'>"; ?> e --></video></p>)
        answer = page.evaluate_script(<<~JS, markup)
          (function(markup){
            var editor = tinymce.get('php');
            editor.setContent(markup);
            return editor.getContent({no_events: true});
          })(arguments[0])
        JS

        expect(answer).to eq('<p><video width="300" height="150"><source src="a.mp4" />' \
                             "<?php echo \"<!-- a > b <!--!> <b onclick='y'>\"; ?> e --></video></p>")
      end
    end

    # insertContent gives the content to the listeners with the selection flag. TinyMCE adds the caret
    # after the content before its parser reads it.
    it 'gives back a comment that insertContent adds as it was written' do
      answer = page.evaluate_script(<<~JS)
        (function(){
          var editor = tinymce.get('protected');
          editor.setContent('<p>a</p>');
          editor.selection.select(editor.getBody(), true);
          editor.selection.collapse(false);
          editor.insertContent('<!-- note <% x %> -->');
          return editor.getContent();
        })()
      JS

      expect(answer.delete("\n")).to eq('<p>a<!-- note <% x %> --></p>')
    end

    # Content can hold the text of a protect comment in a comment, for example after a save that broke
    # that comment. The "-->" of that text ends the comment, as a browser reads it. The comment is then
    # not open at a later match that holds "-->", and a later comment is a comment of its own.
    context 'with the text of a protect comment in a comment before it' do
      let(:broken) { '<p>a</p><!-- n <!--mce:protected %3C%25%20x%20%25%3E--><p>--&gt; b</p>' }

      it 'gives back a match that holds "-->" as it was written, with the content after it' do
        content = "#{broken}<p>c <% a --> b %> d</p><p>e</p>"

        expect(through_the_text_editor(content).delete("\n")).to eq(content)
      end

      it 'gives back a comment with a match as it was written' do
        content = "#{broken}<!-- k <% y %> --><p>e</p>"

        expect(through_the_text_editor(content).delete("\n")).to eq(content)
      end
    end

    # The "-->" of the text of a protect comment also ends a comment that holds a match before that
    # text. The comment is one protected part, with that text at its end.
    it 'gives back a comment with a match that the text of a protect comment ends as it was written' do
      content = '<p>a</p><!-- n <% q %> <!--mce:protected %3C%25%20x%20%25%3E--><p>b</p>'

      expect(through_the_text_editor(content).delete("\n")).to eq(content)
    end

    # The text of a protect comment in a match also ends a comment that is open before the match. The
    # comment and the whole match are one protected part.
    it 'gives back a comment that the text of a protect comment in a match ends as it was written' do
      content = '<p>a</p><!-- n <% a <!--mce:protected %3C%25%20x%20%25%3E--> b %><p>c</p>'

      expect(through_the_text_editor(content).delete("\n")).to eq(content)
    end

    it 'gives back a comment with two parts and a comment that ends with "--!>" as they were written' do
      content = '<p>a</p><!-- <% x %> and <% y %> --><p>b</p><!-- <% z %> --!><p>c</p>'

      expect(through_the_text_editor(content).delete("\n")).to eq(content)
    end

    # A browser ends a comment that nothing closes at the end of the content. Without the rest of
    # "-->", a browser reads the content that the editor adds after the comment as part of the comment.
    { '' => '-->', '-' => '->', '--' => '>', '--!' => '>' }.each do |closing, rest|
      it "gives back a comment that ends the content with \"#{closing}\" and adds \"#{rest}\"" do
        answer = through_the_text_editor("<p>a</p><!-- note <% x %> #{closing}")

        expect(answer.delete("\n")).to eq("<p>a</p><!-- note <% x %> #{closing}#{rest}")
      end
    end

    # A match can hold the "-", the "--" or the "--!" that ends the content. A browser drops those
    # characters from the text of a comment that nothing closes.
    { '-' => '->', '--' => '>', '--!' => '>' }.each do |closing, rest|
      it "gives back a comment that ends the content with a match that ends with \"#{closing}\" and adds \"#{rest}\"" do
        set_up_text_editors(%w[ends], "cama_get_tinymce_settings({selector: selector, protect: [/@@\\w+#{closing}/g]})")
        answer = through_the_text_editor("<p>a</p><!-- note @@x#{closing}", id: 'ends')

        expect(answer.delete("\n")).to eq("<p>a</p><!-- note @@x#{closing}#{rest}")
      end
    end

    it 'gives back a comment that ends the content with a "--" that a match holds only a part of, and adds ">"' do
      set_up_text_editors(%w[ends], 'cama_get_tinymce_settings({selector: selector, protect: [/@@\\w+-/g]})')
      answer = through_the_text_editor('<p>a</p><!-- note @@x--', id: 'ends')

      expect(answer.delete("\n")).to eq('<p>a</p><!-- note @@x-->')
    end

    # A browser reads the content that follows a comment that nothing closes as part of that comment.
    it 'gives back a comment that nothing closes with the markup after it, and adds "-->"' do
      answer = through_the_text_editor('<p>a</p><!-- note <% x %><p>b</p>')

      expect(answer.delete("\n")).to eq('<p>a</p><!-- note <% x %><p>b</p>-->')
    end

    # A browser reads a CR and a LF in a comment as one LF.
    it 'gives back a comment with a CR and a LF as it was written' do
      content = "<p>a</p><!-- note\r\n<% x %> --><p>b</p>"

      expect(through_the_text_editor(content).delete("\n")).to eq(content.delete("\n"))
    end

    # A browser reads a NUL in a comment as the replacement character (U+FFFD). The script writes each
    # NUL of the content that the editor gives back as "NUL".
    it 'gives back a comment with a NUL as it was written' do
      answer = page.evaluate_script(<<~JS)
        (function(){
          var editor = tinymce.get('protected');
          var nul = String.fromCharCode(0);
          editor.setContent('<p>a</p><!-- a' + nul + 'b <% x %> --><p>b</p>');
          return editor.getContent().split(nul).join('NUL');
        })()
      JS

      expect(answer.delete("\n")).to eq('<p>a</p><!-- aNULb <% x %> --><p>b</p>')
    end

    it 'gives back a comment with a part and a page break separator as it was written' do
      content = '<p>a</p><!-- <% x %> <!-- pagebreak --><p>b</p>'

      expect(through_the_text_editor(content).delete("\n")).to eq(content)
    end

    it 'gives back a comment in the text of a script as it was written' do
      content = %(<script>var a = '<!-- <% x %> -->';</script>)

      expect(through_the_text_editor(content)).to eq(content)
    end

    # In the text of a script, a "<!--" in a match starts no comment.
    it 'gives back a part with a "<!--" in the text of a script as it was written' do
      content = %(<script>var a = '<% "<!--" %>'; // -->\n</script>)

      expect(through_the_text_editor(content)).to eq(content)
    end

    # In the text of a script, "<!--<script>" starts a second script, and a browser ends the script at
    # the next closing tag after the first. The comment in that script has the text of the comment
    # after the script.
    it 'gives back a comment after a script that a browser ends at its second closing tag as it was written' do
      content = '<script><!--<script></script><!-- <% x %> --></script><!-- <% x %> --><p>b</p>'

      expect(through_the_text_editor(content).delete("\n")).to eq(content)
    end

    # The content of a template is not in the tree of the document. The listener checks that a browser
    # reads the comment, and that check also reads the content of each template.
    it 'gives back a comment with a part in the content of a template as it was written' do
      set_up_text_editors(%w[templates], <<~JS)
        cama_get_tinymce_settings({selector: selector, protect: [/<%[\\s\\S]*?%>/g], extended_valid_elements: 'template[*]'})
      JS
      answer = through_the_text_editor('<template><!-- note <% x %> --></template>', id: 'templates')

      expect(answer.delete("\n")).to eq('<p><template><!-- note <% x %> --></template></p>')
    end

    # In an svg, a browser reads the content of a title or a style as markup, and a comment there is a
    # comment. The editor reads that content as raw text.
    %w[title style].each do |name|
      it "gives back a comment with a part in the #{name} of an svg as it was written" do
        set_up_text_editors(%w[drawings], <<~JS)
          cama_get_tinymce_settings({selector: selector, protect: [/<%[\\s\\S]*?%>/g], extended_valid_elements: 'svg[*]'})
        JS
        content = "<p><svg><#{name}><!-- n <% x %> --></#{name}></svg></p>"

        expect(through_the_text_editor(content, id: 'drawings').delete("\n")).to eq(content)
      end
    end

    # In the title of an svg, the editor reads the form of the protect comment with "&lt;" and "&gt;" as
    # a comment of the protect setting. In a comment of the content, that form is text of the comment.
    it 'gives back that form of the protect comment in a comment in the title of an svg as it was written' do
      set_up_text_editors(%w[drawings], <<~JS)
        cama_get_tinymce_settings({selector: selector, protect: [/<%[\\s\\S]*?%>/g], extended_valid_elements: 'svg[*]'})
      JS
      content = '<p><svg><title><!-- n &lt;!--mce:protected %3C--&gt; <% x %> --></title></svg></p>'

      expect(through_the_text_editor(content, id: 'drawings').delete("\n")).to eq(content)
    end

    # DOMParser reads the content of a noscript element as markup. A page and the editor read it as raw
    # text.
    it 'gives back a comment with a part in a noscript element as it was written' do
      content = '<noscript><!-- n <% x %> --></noscript><p>b</p>'

      expect(through_the_text_editor(content).delete("\n")).to eq(content)
    end

    # The editor encodes the text of the value, and the match stays as it was written.
    it 'gives back a match in the text of a comment in an attribute value as it was written' do
      answer = through_the_text_editor('<p title="<!-- <% x %> -->">a</p>')

      expect(answer).to eq('<p title="&lt;!-- <% x %> --&gt;">a</p>')
    end

    # escape() keeps letters, digits and "@*_+-./". The protect setting writes the matches after the
    # listener of the comments, and a pattern of only such characters must not match in the protected part.
    it 'gives back a comment with a match of only the characters that escape() keeps as it was written' do
      set_up_text_editors(%w[letters], 'cama_get_tinymce_settings({selector: selector, protect: [/@@\\w+@@/g]})')
      content = '<p>a</p><!-- note @@name@@ --><p>b</p>'

      expect(through_the_text_editor(content, id: 'letters').delete("\n")).to eq(content)
    end

    # The protected part writes each character as a "%" code. The protect setting hides that part from the
    # patterns, so a pattern that matches "%" codes does not match in it.
    it 'gives back a comment with a match of a pattern that matches "%" codes as it was written' do
      set_up_text_editors(%w[codes], 'cama_get_tinymce_settings({selector: selector, protect: [/%\\w+%/g]})')
      content = '<p>a</p><!-- note %name% --><p>b</p>'

      expect(through_the_text_editor(content, id: 'codes').delete("\n")).to eq(content)
    end

    it 'gives back a comment with a part in an editor without the protect setting as it was written' do
      set_up_text_editors(%w[unprotected], 'cama_get_tinymce_settings({selector: selector})')
      content = '<p>a</p><!-- note <% x %> --><p>b</p>'

      expect(through_the_text_editor(content, id: 'unprotected').delete("\n")).to eq(content)
    end
  end

  # An undo writes the markup of the editor again in the raw format. There each match is already the
  # comment of the protect setting, and the patterns run again.
  context 'with an undo' do
    # The content that the text editor with the field id `id` returns after it gets the markup, gets a
    # new paragraph and undoes that change.
    def after_an_undo(markup, id: 'protected')
      page.evaluate_script(<<~JS, markup, id)
        (function(markup, id){
          var editor = tinymce.get(id);
          editor.setContent(markup);
          editor.undoManager.clear();
          editor.undoManager.add();
          editor.getBody().appendChild(editor.getDoc().createElement('p')).textContent = 'c';
          editor.undoManager.add();
          editor.undoManager.undo();
          return editor.getContent();
        })(arguments[0], arguments[1])
      JS
    end

    it 'gives back a match in text, in an attribute value and in a comment as before the change' do
      answer = after_an_undo('<p>a <% x %> b</p><p title="<% y %>">t</p><!-- note <% z %> -->')

      expect(answer.delete("\n")).to eq('<p>a <% x %> b</p><p title="<% y %>">t</p><!-- note <% z %> -->')
    end

    # escape() keeps letters, digits and "@*_+-./". A pattern of only such characters can match again
    # in the comment of the protect setting.
    [
      '<p>a @@name@@ b</p>',
      '<p title="x @@name@@">a</p>',
      '<script>var a = "@@name@@";</script>',
      '<p>a</p><!-- note @@name@@ -->'
    ].each do |content|
      it "gives back #{content} as before the change with a pattern of only the characters that escape() keeps" do
        set_up_text_editors(%w[letters], 'cama_get_tinymce_settings({selector: selector, protect: [/@@\\w+@@/g]})')

        expect(after_an_undo(content, id: 'letters').delete("\n")).to eq(content)
      end
    end

    # The comment of the protect setting holds a "-->" of the match as "--%3E". That is not the end of
    # the comment, and the pattern matches the escaped match again.
    it 'gives back a match with a "-->" as before the change with a pattern that matches the escaped match' do
      set_up_text_editors(%w[escaped], 'cama_get_tinymce_settings({selector: selector, protect: [/@@[^@]+@@/g]})')
      content = '<p>@@a --> b@@</p>'

      expect(after_an_undo(content, id: 'escaped').delete("\n")).to eq(content)
    end

    # The media plugin keeps the content of a video escaped in data-mce-html. There the comment of the
    # protect setting ends with "--%3E", and in an attribute value with "--%26gt%3B". The settings of
    # core give another default of media_filter_html in each version, so the spec sets it.
    it 'gives back a match in the content of a video as before the change with /@@\w+@@/g' do
      set_up_text_editors(%w[letters], <<~JS)
        cama_get_tinymce_settings({selector: selector, protect: [/@@\\w+@@/g], media_filter_html: true})
      JS
      answer = after_an_undo('<p><video><source src="a.mp4" title="@@name@@">@@name@@</video></p>', id: 'letters')

      expect(answer)
        .to eq('<p><video width="300" height="150"><source src="a.mp4" title="@@name@@" />@@name@@</video></p>')
    end

    # A pattern that finds comments can also find the comment of the protect setting.
    it 'gives back a comment as before the change with a pattern that finds comments' do
      set_up_text_editors(%w[comments],
                          'cama_get_tinymce_settings({selector: selector, protect: [/<!--[\\s\\S]*?-->/g]})')
      content = '<p>a</p><!-- c --><p>b</p>'

      expect(after_an_undo(content, id: 'comments').delete("\n")).to eq(content)
    end

    it 'gives back a match in a match of an earlier pattern as before the change' do
      set_up_text_editors(%w[two],
                          'cama_get_tinymce_settings({selector: selector, protect: [/<%[\\s\\S]*?%>/g, /@@\\w+@@/g]})')
      content = '<p><% t("@@x@@") %> @@y@@</p>'

      expect(after_an_undo(content, id: 'two').delete("\n")).to eq(content)
    end

    # The editor writes the class value with double quotes. Thus at an undo, the later pattern also
    # matches the div, and holds the comment of the earlier match.
    it 'gives back a match in a later match that holds its comment only after an undo' do
      set_up_text_editors(%w[two], <<~JS)
        cama_get_tinymce_settings({selector: selector, protect: [/<%[\\s\\S]*?%>/g, /<div class="raw">[\\s\\S]*?<\\/div>/g]})
      JS

      expect(after_an_undo("<div class='raw'><% x %></div>", id: 'two').delete("\n"))
        .to eq('<div class="raw"><% x %></div>')
    end

    # In the markup of the editor, the text of a text area holds the comment of a match with "&lt;" and
    # "&gt;". There that form is the comment of the protect setting.
    it 'gives back a match in a text area that a later match holds only after an undo' do
      set_up_text_editors(%w[two], <<~JS)
        cama_get_tinymce_settings({selector: selector, protect: [/<%[\\s\\S]*?%>/g, /<textarea class="raw">[\\s\\S]*?<\\/textarea>/g], extended_valid_elements: 'textarea[*]'})
      JS

      expect(after_an_undo("<p><textarea class='raw'><% x %></textarea></p>", id: 'two').delete("\n"))
        .to eq('<p><textarea class="raw"><% x %></textarea></p>')
    end

    # A browser writes a "<" and a ">" in an attribute value as "&lt;" and "&gt;". There that form is the
    # comment of the protect setting.
    it 'gives back a match in an attribute value that a later match holds only after an undo' do
      set_up_text_editors(%w[two], <<~JS)
        cama_get_tinymce_settings({selector: selector, protect: [/<%[\\s\\S]*?%>/g, /<p class="raw"[\\s\\S]*?<\\/p>/g]})
      JS

      expect(after_an_undo(%(<p class='raw' title="<% y %>">t</p>), id: 'two').delete("\n"))
        .to eq('<p class="raw" title="<% y %>">t</p>')
    end

    # The editor writes a ">" of the text as "&gt;". Thus at an undo, the later pattern also matches
    # that text. Its match holds the comment of the earlier match, and starts a comment of the content.
    it 'gives back a match in a later match that starts a comment only after an undo' do
      set_up_text_editors(%w[two], <<~JS)
        cama_get_tinymce_settings({selector: selector, protect: [/<%[\\s\\S]*?%>/g, /&gt;[\\s\\S]*?<!--/g]})
      JS

      expect(after_an_undo('<p>a > <% x %> <!-- n --> b</p>', id: 'two').delete("\n"))
        .to eq('<p>a &gt; <% x %> <!-- n --> b</p>')
    end

    # At an undo, a marker of letters takes the place of the comment of the protect setting in a copy.
    # The search of a later pattern reads one character in that place, so those letters start no match.
    it 'gives back a match as before the change with a later pattern that can start in a marker' do
      set_up_text_editors(%w[two], <<~JS)
        cama_get_tinymce_settings({selector: selector, protect: [/<%[\\s\\S]*?%>/g, /[a-z]{2}@\\w+/g]})
      JS
      content = '<p><% x %>@foo</p>'

      expect(after_an_undo(content, id: 'two').delete("\n")).to eq(content)
    end
  end

  # A pattern does not find a match in the comment that an earlier pattern writes. Thus "@@x@@" stays in
  # the match of "<% %>", in each order of the patterns.
  context 'with two patterns' do
    [
      '[/<%[\\s\\S]*?%>/g, /@@\\w+@@/g]',
      '[/@@\\w+@@/g, /<%[\\s\\S]*?%>/g]'
    ].each do |patterns|
      it "gives back a match in a match of another pattern as it was written with protect: #{patterns}" do
        set_up_text_editors(%w[two], "cama_get_tinymce_settings({selector: selector, protect: #{patterns}})")
        content = '<p><% t("@@x@@") %> @@y@@</p>'

        expect(through_the_text_editor(content, id: 'two').delete("\n")).to eq(content)
      end
    end

    # A marker of letters takes the place of a match in a copy. The search of a later pattern reads one
    # character in that place, so those letters start no match. The HTML comment of the content
    # checks the listener of the comments too.
    it 'gives back a match before a later match that can start in its marker as it was written' do
      set_up_text_editors(%w[two], <<~JS)
        cama_get_tinymce_settings({selector: selector, protect: [/<%[\\s\\S]*?%>/g, /[a-z]{2}@\\w+/g]})
      JS
      content = '<p>a</p><!-- n <% y %> --><p><% x %>@foo</p>'

      expect(through_the_text_editor(content, id: 'two').delete("\n")).to eq(content)
    end

    # The later pattern can start with a "z", the last letter of a marker. Its search reads one
    # character in the place of the earlier match, and finds the match after it. Without its protect
    # comment, the editor removes the unknown tag of that match.
    it 'gives back a later match after a marker that the later pattern can start in as it was written' do
      set_up_text_editors(%w[two], <<~JS)
        cama_get_tinymce_settings({selector: selector, protect: [/<%[\\s\\S]*?%>/g, /z?@<[^>]*>/g]})
      JS
      content = '<p><% x %>@<x-y></p>'

      expect(through_the_text_editor(content, id: 'two').delete("\n")).to eq(content)
    end

    # With the "u" flag, an emoji is one character of two code units. The later pattern has an empty
    # match before each emoji. The search goes on after the whole emoji, so it does not find the same
    # match again.
    it 'goes on after an emoji when a later pattern with the "u" flag has an empty match before it' do
      set_up_text_editors(%w[two], <<~JS)
        cama_get_tinymce_settings({selector: selector, protect: [/<%[\\s\\S]*?%>/g, new RegExp('(?=' + String.fromCodePoint(0x1F600) + ')', 'gu')]})
      JS
      emoji = 0x1F600.chr(Encoding::UTF_8)
      content = "<p>#{emoji}<% x %> #{emoji}</p>"

      expect(through_the_text_editor(content, id: 'two').delete("\n")).to eq(content)
    end

    # A later pattern reads one character in the place of an earlier match. Thus "[\s\S]*?" and "[^>]*"
    # go through that match, also when it holds the end of the later pattern or a ">".
    {
      '[/<%[\\s\\S]*?%>/g, /\\[raw\\][\\s\\S]*?\\[\\/raw\\]/g]' => '<p>[raw]<x-y> <%= "[/raw]" %> </x-y>[/raw]</p>',
      '[/<%[\\s\\S]*?%>/g, /<\\/?x-y[^>]*>/g]' => '<p><x-y a="<%= a > b %>">c</x-y></p>'
    }.each do |patterns, content|
      it "gives back #{content} as it was written with protect: #{patterns}" do
        set_up_text_editors(%w[two], "cama_get_tinymce_settings({selector: selector, protect: #{patterns}})")

        expect(through_the_text_editor(content, id: 'two').delete("\n")).to eq(content)
      end
    end

    # The later pattern can end with a "<". Its search does not read the "<" of the earlier match, so
    # its match is "@@a", and the editor has one protect comment for each match.
    it 'writes a later match that can end with the first character of an earlier match' do
      set_up_text_editors(%w[two], <<~JS)
        cama_get_tinymce_settings({selector: selector, protect: [/<%[\\s\\S]*?%>/g, /@@\\w+<?/g]})
      JS
      answer = page.evaluate_script(<<~JS)
        (function(){
          var editor = tinymce.get('two');
          editor.setContent('<p>@@a<% x %> c</p>');
          return [editor.getBody().innerHTML.split('mce:protected').length - 1, editor.getContent()];
        })()
      JS

      expect(answer).to eq([2, '<p>@@a<% x %> c</p>'])
    end

    # In the text of a paragraph, the form of the protect comment with "&lt;" and "&gt;" is text of the
    # content.
    it 'gives back that form of the protect comment in a paragraph that a later match holds as it was written' do
      set_up_text_editors(%w[two], <<~JS)
        cama_get_tinymce_settings({selector: selector, protect: [/<%[\\s\\S]*?%>/g, /<p>a[\\s\\S]*?<\\/p>/g]})
      JS
      content = '<p>a &lt;!--mce:protected %3C--&gt; b</p>'

      expect(through_the_text_editor(content, id: 'two').delete("\n")).to eq(content)
    end

    # Content can hold the text of a comment of the protect setting. In a match, that text is part of
    # the match. A match gets the match of such a comment only at an undo.
    it 'gives back the text of a protect comment in a match as it was written' do
      content = '<p><%= "<!--mce:protected %3C-->" %> b</p>'

      expect(through_the_text_editor(content)).to eq(content)
    end

    # The protected part of a comment with a match holds "%2D" in the place of each "-". The text of
    # a protect comment in the content can hold "%2D" too, and it is still text of the match.
    it 'gives back the text of a protect comment with "%2D" in a match as it was written' do
      content = '<p><%= "<!--mce:protected a%2Db-->" %> b</p>'

      expect(through_the_text_editor(content)).to eq(content)
    end

    # insertContent writes two times in one task: the editor reads the first write, and then writes
    # its markup. There the span has the quotation marks of its attribute, so the later pattern has
    # its first match. That match holds the protected part of the comment from the first write.
    it 'gives back a comment in a later match that only the second write of insertContent has' do
      set_up_text_editors(%w[two], <<~JS)
        cama_get_tinymce_settings({selector: selector, protect: [/<%[\\s\\S]*?%>/g, /<span class="raw"[^>]*>[\\s\\S]*?<\\/span>/g]})
      JS
      answer = page.evaluate_script(<<~JS)
        (function(){
          var editor = tinymce.get('two');
          editor.setContent('<p>a</p>');
          editor.selection.select(editor.getBody(), true);
          editor.selection.collapse(false);
          editor.insertContent('<span class=raw><!-- n <% x %> --></span>');
          return editor.getContent();
        })()
      JS

      expect(answer).to include('<!-- n <% x %> --></span>')
    end

    # A marker of letters takes the place of a match in a copy. The search of a later pattern reads one
    # character in that place, and "\w" does not match it. Thus the later pattern has no match, and
    # the author still sees "[a" and "b]" in the editor.
    it 'leaves the text around a match in the editor when only the marker makes a later pattern match' do
      set_up_text_editors(%w[two], <<~JS)
        cama_get_tinymce_settings({selector: selector, protect: [/<%[\\s\\S]*?%>/g, /\\[\\w+\\]/g]})
      JS
      answer = page.evaluate_script(<<~JS)
        (function(){
          var editor = tinymce.get('two');
          editor.setContent('<p>[a<% x %>b] c</p>');
          return [editor.getBody().textContent, editor.getContent()];
        })()
      JS

      expect(answer).to eq(['[ab] c', '<p>[a<% x %>b] c</p>'])
    end

    # In the content, the later pattern matches only "@@a". The letters of the marker after it do not
    # make that match longer, so the editor has one protect comment for each match.
    it 'ends a later match before the marker of an earlier match' do
      set_up_text_editors(%w[two], <<~JS)
        cama_get_tinymce_settings({selector: selector, protect: [/<%[\\s\\S]*?%>/g, /@@\\w+/g]})
      JS
      answer = page.evaluate_script(<<~JS)
        (function(){
          var editor = tinymce.get('two');
          editor.setContent('<p>@@a<% x %> c</p>');
          return [editor.getBody().innerHTML.split('mce:protected').length - 1, editor.getContent()];
        })()
      JS

      expect(answer).to eq([2, '<p>@@a<% x %> c</p>'])
    end

    # A later pattern reads one character in the place of an earlier match. Thus its lookahead does not
    # read the "<" of that match, and the later pattern has no match. The editor removes the unknown
    # tag, which has no protect comment.
    it 'writes no protect comment for a later pattern whose lookahead reads an earlier match' do
      set_up_text_editors(%w[two], <<~JS)
        cama_get_tinymce_settings({selector: selector, protect: [/<%[\\s\\S]*?%>/g, /<x-y>(?=<)/g]})
      JS
      answer = page.evaluate_script(<<~JS)
        (function(){
          var editor = tinymce.get('two');
          editor.setContent('<p>a <x-y><% x %> b</p>');
          return [editor.getBody().innerHTML.split('mce:protected').length - 1, editor.getContent()];
        })()
      JS

      expect(answer).to eq([1, '<p>a <% x %> b</p>'])
    end

    # The content has no letter after "foo", so the later pattern has no match there. The letters of a
    # marker after "foo" make no match, and the editor has one protect comment.
    it 'writes no protect comment for a later pattern whose lookahead finds only the letters of a marker' do
      set_up_text_editors(%w[two], <<~JS)
        cama_get_tinymce_settings({selector: selector, protect: [/<%[\\s\\S]*?%>/g, /foo(?=[a-z])/g]})
      JS
      answer = page.evaluate_script(<<~JS)
        (function(){
          var editor = tinymce.get('two');
          editor.setContent('<p>foo<% x %> c</p>');
          return [editor.getBody().innerHTML.split('mce:protected').length - 1, editor.getContent()];
        })()
      JS

      expect(answer).to eq([1, '<p>foo<% x %> c</p>'])
    end
  end

  # A comment in the place of the "<" or the ">" of a tag breaks the tag. A match can start with the
  # end of a tag, ">" or "/>", or end with the start of a tag, "<" or "</". Those characters stay in
  # the content, and only the rest of the match is a protected part.
  context 'with a match that holds the start or the end of a tag' do
    before do
      set_up_text_editors(%w[tag], <<~JS)
        cama_get_tinymce_settings({selector: selector, protect: [/\\/?>\\[\\w+\\]/g, /@@\\w+<\\/?/g]})
      JS
    end

    # The elements that the editor shows for the markup, and the content that it gives back.
    def elements_and_content(markup, selector)
      page.evaluate_script(<<~JS, markup, selector)
        (function(markup, selector){
          var editor = tinymce.get('tag');
          editor.setContent(markup);
          return [editor.getBody().querySelectorAll(selector).length, editor.getContent().replace(/\\n/g, '')];
        })(arguments[0], arguments[1])
      JS
    end

    it 'gives back a match that starts with the ">" of a start tag as it was written' do
      content = '<p>a</p><p>[y] b</p>'

      expect(elements_and_content(content, 'p')).to eq([2, content])
    end

    it 'gives back a match that starts with the ">" of an end tag as it was written' do
      content = '<p><em>a</em>[y] b</p>'

      expect(elements_and_content(content, 'em')).to eq([1, content])
    end

    it 'gives back a match that starts with the "/>" of a tag as it was written' do
      content = '<p>a<br />[y] b</p>'

      expect(elements_and_content(content, 'br:not([data-mce-bogus])')).to eq([1, content])
    end

    it 'gives back a match that ends with the "<" of a start tag as it was written' do
      content = '<p>@@a<em>b</em> c</p>'

      expect(elements_and_content(content, 'em')).to eq([1, content])
    end

    it 'gives back a match that ends with the "</" of an end tag as it was written' do
      content = '<p><em>b @@a</em> c</p>'

      expect(elements_and_content(content, 'em')).to eq([1, content])
    end

    # The editor drops a tag of an element that its schema does not hold. The "<" or the "</" of a
    # match before such a tag stays in the match, and the tag comes back as it was written.
    ['<p>a @@b<my-tag y>t c</p>', '<p>a @@b</my-tag> c</p>'].each do |content|
      it "gives back the match before the tag that the editor drops of #{content} as it was written" do
        expect(elements_and_content(content, 'p')).to eq([1, content])
      end
    end

    # The parser of the editor does not read a tag whose "<" a match holds, or that holds a match.
    # It then read a tag in the attributes of that tag, where a browser reads none. A text area
    # there took the rest of the content as its text. Thus the start of a tag at the end of a match
    # counts only where a browser reads text.
    ['<p>a @@b<x @@c<textarea y>t</p><p>d</p>', '<p>a <x @@c<textarea y>t</p><p>d</p>'].each do |content|
      it "shows no text area for the match in the tag of #{content}" do
        elements, read = elements_and_content(content, 'textarea')

        expect(elements).to eq(0)
        expect(read).to end_with('<p>d</p>')
      end
    end

    it 'gives back a match that ends with the "</" of the end tag of a script as it was written' do
      content = '<script>var a = "@@a</script><p>b</p>'

      expect(elements_and_content(content, 'p')).to eq([1, content])
    end

    # The text of a match is the whole match where its ">" or its "<" is text of the content.
    it 'gives back a match that starts with a ">" of the text, or ends with a "<" of the text, as it was written' do
      content = '<p>a >[y] b @@c< d</p>'

      expect(elements_and_content(content, 'p')).to eq([1, content])
    end

    # The comment of the second match is in the tag, outside a quoted value, and its ">" ends the tag
    # for the editor. Thus the first match keeps its "<". The editor gets an element in the place of
    # the tag, and a read writes the tag as it was written.
    it 'gives back a match that ends with a "<" before a name as it was written when a later match breaks that tag' do
      content = '<p>@@a<em @@b< >c</p>'

      expect(elements_and_content(content, 'em')).to eq([1, content])
    end

    it 'gives back a comment with a match after a match that starts with the ">" of a tag as it was written' do
      content = '<p>a</p><p>[y] <!-- n @@b< --> c</p>'

      expect(elements_and_content(content, 'p')).to eq([2, content])
    end

    # A match can end with the "<" and the first characters of a tag name. It can also start in a
    # tag that starts before it, and hold the ">" of that tag. The part of the match in the tag
    # stays in the content.
    context 'with a match that holds more of a tag' do
      # The elements that the editor shows for the markup, and the content that it gives back.
      def elements_and_content_with(patterns, markup, selector)
        set_up_text_editors(%w[more], "cama_get_tinymce_settings({selector: selector, protect: #{patterns}})")
        page.evaluate_script(<<~JS, markup, selector)
          (function(markup, selector){
            var editor = tinymce.get('more');
            editor.setContent(markup);
            return [editor.getBody().querySelectorAll(selector).length, editor.getContent().replace(/\\n/g, '')];
          })(arguments[0], arguments[1])
        JS
      end

      it 'gives back a match that ends with the first characters of a tag name as it was written' do
        content = '<p>@@a<em>b @@c</em> d</p>'

        expect(elements_and_content_with('[/@@\w+<\/?e/g]', content, 'em')).to eq([1, content])
      end

      it 'gives back a match that starts with the last characters of a tag name as it was written' do
        content = '<p>a <em>[y] b</em></p>'

        expect(elements_and_content_with('[/m>\[\w+\]/g]', content, 'em')).to eq([1, content])
      end

      it 'gives back a match that starts with the last characters of the name of an end tag as it was written' do
        content = '<p>a <em>b</em>[y] c</p>'

        expect(elements_and_content_with('[/m>\[\w+\]/g]', content, 'em')).to eq([1, content])
      end

      it 'gives back a match that starts in an attribute value and holds the ">" of the tag as it was written' do
        content = '<p class="x">[y] b</p>'

        expect(elements_and_content_with('[/x">\[\w+\]/g]', content, 'p.x')).to eq([1, content])
      end

      # The match is code for the editor. A "<" and a letter in it start no tag, also when a ">"
      # comes after the match.
      it 'gives back a match that holds a "<" and more than a name as one part' do
        content = '<p>{{ a<b }} c &gt; d</p>'

        expect(elements_and_content_with('[/\{\{[\s\S]*?\}\}/g]', content, 'b, strong')).to eq([0, content])
      end

      it 'gives back a match with a ">" in a quoted attribute value as one part' do
        content = '<p title="{{ a > b }}">c</p>'

        expect(elements_and_content_with('[/\{\{[\s\S]*?\}\}/g]', content, 'p[title]')).to eq([1, content])
      end
    end

    it 'gives back a match that starts with the ">" of a tag after an undo' do
      content = '<p>a</p><p>[y] b</p>'
      answer = page.evaluate_script(<<~JS, content)
        (function(markup){
          var editor = tinymce.get('tag');
          editor.setContent(markup);
          editor.undoManager.clear();
          editor.undoManager.add();
          editor.getBody().appendChild(editor.getDoc().createElement('p')).textContent = 'c';
          editor.undoManager.add();
          editor.undoManager.undo();
          return editor.getContent().replace(/\\n/g, '');
        })(arguments[0])
      JS

      expect(answer).to eq(content)
    end
  end

  # The editor reads the text from "<?" and a name to the next "?>" or "/>" as a processing
  # instruction, and writes that text encoded. A comment of the protect setting there comes back
  # escaped. Thus a processing instruction with a match is one protected part.
  context 'with a part in a processing instruction' do
    it 'gives back a processing instruction with a match as it was written' do
      content = '<p>a <?x b <% y %> c?> d</p>'

      expect(through_the_text_editor(content)).to eq(content)
    end

    it 'gives back a processing instruction with two matches as it was written' do
      content = '<p>a <?x <% y %> b <% z %>?> d</p><p><% w %></p>'

      expect(through_the_text_editor(content).delete("\n")).to eq(content)
    end

    # A browser ends the processing instruction at its first ">", and reads the comment after it.
    # The editor reads that comment as text of the processing instruction.
    it 'gives back a processing instruction with a comment that holds a match as it was written' do
      content = '<p>a <?x b > <!-- <% y %> --> c?> d</p>'

      expect(through_the_text_editor(content)).to eq(content)
    end

    # The code of a match can hold a "?>". The processing instruction then ends after the match.
    it 'gives back a processing instruction with a match that holds a "?>" as it was written' do
      content = '<p>a <?x <% y ?> z %> c?> d</p>'

      expect(through_the_text_editor(content)).to eq(content)
    end

    # A comment in the place of the "<?" or of the "?>" breaks the processing instruction. Those
    # characters stay in the content, as the start and the end of a tag do.
    context 'with a match that holds the start or the end of a processing instruction' do
      # The paragraphs that the editor shows for the markup, and the content that it gives back.
      def paragraphs_and_content(markup, patterns)
        set_up_text_editors(%w[edge], "cama_get_tinymce_settings({selector: selector, protect: #{patterns}})")
        page.evaluate_script(<<~JS, markup)
          (function(markup){
            var editor = tinymce.get('edge');
            editor.setContent(markup);
            return [editor.getBody().querySelectorAll('p').length, editor.getContent().replace(/\\n/g, '')];
          })(arguments[0])
        JS
      end

      ['/@@\w+<\?/g', '/@@\w+</g'].each do |pattern|
        it "gives back a match of #{pattern.delete('\\')} before a processing instruction as it was written" do
          content = '<p>@@a<?x b?> c</p><p>d</p>'

          expect(paragraphs_and_content(content, "[#{pattern}]")).to eq([2, content])
        end
      end

      ['/\?>\[\w+\]/g', '/>\[\w+\]/g'].each do |pattern|
        it "gives back a match of #{pattern.delete('\\')} after a processing instruction as it was written" do
          content = '<p>a <?x b?>[y] c</p><p>d</p>'

          expect(paragraphs_and_content(content, "[#{pattern}]")).to eq([2, content])
        end
      end

      # Without its end, the processing instruction goes on to the next "/>", and hides the content.
      ['/\[\w+\]\?>/g', '/\[\w+\]\?/g'].each do |pattern|
        it "gives back a match of #{pattern.delete('\\')} at the end of a processing instruction as it was written" do
          content = '<p>a <?x b [y]?> c</p><p>d<br />e</p>'

          expect(paragraphs_and_content(content, "[#{pattern}]")).to eq([2, content])
        end
      end
    end

    # The parser of the editor ends a processing instruction at a "?" that ends the content.
    it 'gives back a processing instruction with a match that ends the content, and adds no ">"' do
      content = '<p>a</p><?x b <% y %> c?'

      expect(through_the_text_editor(content).delete("\n")).to eq(content)
    end

    it 'gives back a processing instruction with a match after an undo' do
      content = '<p>a <?x b <% y %> c?> d</p>'
      answer = page.evaluate_script(<<~JS, content)
        (function(markup){
          var editor = tinymce.get('protected');
          editor.setContent(markup);
          editor.undoManager.clear();
          editor.undoManager.add();
          editor.getBody().appendChild(editor.getDoc().createElement('p')).textContent = 'c';
          editor.undoManager.add();
          editor.undoManager.undo();
          return editor.getContent();
        })(arguments[0])
      JS

      expect(answer).to eq(content)
    end
  end

  # The search finds a string as it is written. It gives only the first match of a string or of a
  # pattern without the "g" flag, as replace() does. A match in a comment that the editor keeps as it
  # was written does not count, also a match that starts that comment. The editor removes the unknown
  # tag of a match without its protect comment, and escapes a "<%" there.
  context 'with a string or a pattern without the "g" flag' do
    it 'gives back the first match of a string as it was written' do
      set_up_text_editors(%w[first], 'cama_get_tinymce_settings({selector: selector, protect: ["<x-y>(1)"]})')

      expect(through_the_text_editor('<p><x-y>(1) <x-y>(1)</p>', id: 'first').delete("\n"))
        .to eq('<p><x-y>(1) (1)</p>')
    end

    it 'gives back the first match of a pattern without the "g" flag as it was written' do
      set_up_text_editors(%w[first], 'cama_get_tinymce_settings({selector: selector, protect: [/<%[\\s\\S]*?%>/]})')

      expect(through_the_text_editor('<p><% x %> <% y %></p>', id: 'first').delete("\n"))
        .to eq('<p><% x %> &lt;% y %&gt;</p>')
    end

    # The first match is in the first comment, and the editor keeps that comment. The next match is in
    # the second comment.
    ['[/<%[\\s\\S]*?%>/]', '["<% x %>"]'].each do |patterns|
      it "gives back two comments with a match as they were written with protect: #{patterns}" do
        set_up_text_editors(%w[first], "cama_get_tinymce_settings({selector: selector, protect: #{patterns}})")
        content = '<!-- a <% x %> --><!-- b <% x %> --><p>c</p>'

        expect(through_the_text_editor(content, id: 'first').delete("\n")).to eq(content)
      end
    end
  end

  # At the drag of a custom field, core removes its text editor. At the drop, core makes a new text
  # editor from the settings of the removed editor.
  it 'gives back a match in a text editor that gets the settings of a removed editor' do
    page.execute_script(<<~JS)
      var editor = tinymce.get('protected'), settings = editor.settings;
      editor.remove();
      new tinymce.Editor('protected', settings, tinymce.EditorManager).render();
    JS
    wait_for_text_editor("tinymce.get('protected')")

    expect(through_the_text_editor('<p>a <% x %> b</p>')).to eq('<p>a <% x %> b</p>')
  end

  it 'leaves the content of a text editor without the protect setting as the editor gives it' do
    set_up_text_editors(%w[unprotected], 'cama_get_tinymce_settings({selector: selector})')
    content = "<script>var a = '<!--mce:protected %3C-->';</script><p title=\"&lt;!--mce:protected %3C--&gt;\">a</p>"

    expect(through_the_text_editor(content, id: 'unprotected').delete("\n")).to eq(content)
  end

  it 'keeps a page break separator in text like a protected part, in an editor without the protect setting' do
    set_up_text_editors(%w[unprotected], 'cama_get_tinymce_settings({selector: selector})')
    content = "<script>var a = '<!--mce:protected <!-- pagebreak -->-->';</script>"

    expect(through_the_text_editor(content, id: 'unprotected').delete("\n")).to eq(content)
  end
end
