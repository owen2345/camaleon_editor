jQuery(function(){
    // Run this script only one time on a page. The Admin AJAX plugin loads an admin page in place,
    // and the response evaluates this script again. jQuery, TinyMCE and the hook lists stay. A
    // second run adds each hook again (a second toolbar button). It also makes the registries
    // again, without the block kinds and rows of other scripts.
    if($.fn.gridEditor) return;
    init_grid_editor();

    // Grid nodes and the jQuery plugin of TinyMCE. A script (a plugin, a theme or the page) installs
    // that plugin when it first calls jQuery's tinymce() with settings on a set that is not empty.
    // After that, these jQuery methods change for an element that carries the id of a text editor:
    // - html(), text(), val() and attr("value") read the content of that text editor. With a value,
    //   they write the value into that text editor and not into the element. They also remove each
    //   text editor whose panel id a descendant of the element carries.
    // - append() and prepend() add a string to the content of that text editor. They skip the
    //   element, also for a node or a jQuery object, which then goes into no element.
    // - remove() also removes that text editor.
    // remove(), replaceWith(), replaceAll() and empty() also remove each text editor whose panel id
    // ("<id>_parent", on a span or a div with the class "mceEditor") a descendant of the set carries.
    // Stored content and templates can give a grid node any id, for example the id of the post's
    // text editor. For this reason, the grid editor and its block forms use the helpers below on
    // grid nodes. Elsewhere they use DOM calls, or the jQuery methods that the plugin does not change.

    // Removes the nodes of a set from the page with their jQuery data and handlers, as jQuery's
    // remove() does. Returns the set.
    $.fn.gridEditorRemove = function(){
        $.cleanData(this.find("*").addBack());
        return this.detach();
    };
    // The markup in the first element of a set, or "" for an empty set.
    $.fn.gridEditorMarkup = function(){ return this.length ? this[0].innerHTML : ""; };
    // The text of the elements of a set, as jQuery's text() returns it.
    $.fn.gridEditorText = function(){ return $.map(this, function(node){ return node.textContent; }).join(""); };
    // Removes the children of an element with their jQuery data and handlers, as jQuery's empty() does.
    function empty_node(element){
        $.cleanData($(element).find("*"));
        element.textContent = "";
    }

    $.fn.fadeDestroy = function(speed){ $(this).fadeOut(speed, function(){ $(this).gridEditorRemove(); }) }
    // The class of a part that the author deleted: a column or block of the grid, or an item in the
    // list of a block form (a tab, a slide, an accordion panel). The part stays in the page while it
    // fades out. During the fade it is inert: it gets no mouse clicks and no keyboard focus. The
    // pointer-events style also stops mouse clicks in a browser without the inert attribute. No
    // export of the grid includes the part, and no block form reads it at Save.
    var DELETED = "grid-deleted";
    $.fn.gridEditorFadeDeleted = function(){
        this.addClass(DELETED).attr("inert", "").css("pointer-events", "none").fadeDestroy();
        return this;
    };
    // The items in the list of a block form, without the deleted items that still fade out.
    $.fn.gridEditorListedItems = function(){ return this.find("tbody tr").not("."+DELETED); };
    $.fn.isGridEditorContent = function(str){ return str.match(/^\<div\>\[grid_editor/); } // verify is text is a content for grid editor
    // remove libraries shortcode text from grid editor: the marker only, up to ITS closing bracket - a greedy
    // match would run on to the last "]</div>" of the content and take the grid along. Whatever isGridEditorContent
    // takes for a marker comes off, with or without a libraries list: a marker left in would be read as the grid.
    $.fn.skipGridEditorLibraries = function(str){ return str.replace(/^\<div\>\[grid_editor[^\]]*\]\<\/div\>/, ""); }
    $.fn.gridEditor_extra_rows = [];
    $.fn.gridEditor_libraries = [];

    // A value on its way into a quoted attribute of a markup string. The block builders assemble their
    // markup by concatenation: a url holding a quote would end the attribute and go on as markup of
    // its own. The browser reads the escaped value back as the same url, on the public page too.
    $.fn.gridEditorEscapeHtml = function(text){
        return String(text == null ? "" : text).replace(/[&<>"']/g, function(character){
            return {"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[character];
        });
    };

    //********************** editor content options **********************//
    // The editor's own blocks, named and described in the admin language. The palette writes a
    // description into a title attribute as it is - a block another plugin registers gives its own -
    // so a translated one is escaped here, as tooltip() escapes the strings it is given.
    var hint = $.fn.gridEditorEscapeHtml;
    $.fn.gridEditor_options = {
        text: {title: I18n("grid_editor.block_text", "Text"), description: hint(I18n("grid_editor.block_text_hint", "Permits you to include plain text in any column.")), libraries: [], callback: grid_text_builder},
        editor: {title: I18n("grid_editor.block_editor", "Editor"), description: hint(I18n("grid_editor.block_editor_hint", "Permits you to include HTML text in any column.")), libraries: [], callback: grid_editor_builder},
        tab: {title: I18n("grid_editor.block_tab", "Tabs"), description: hint(I18n("grid_editor.block_tab_hint", "Permits you to include a tabs container in any column.")), callback: grid_tab_builder},
        slider: {title: I18n("grid_editor.block_slider", "Slider"), description: hint(I18n("grid_editor.block_slider_hint", "Permits you to include a slider animation in any column.")), callback: grid_slider_builder},
        image: {title: I18n("grid_editor.block_image", "Image"), description: hint(I18n("grid_editor.block_image_hint", "Permits you to include an image.")), callback: grid_image_builder},
        video: {title: I18n("grid_editor.block_video", "Video"), description: hint(I18n("grid_editor.block_video_hint", "Permits you to include a video.")), callback: grid_video_builder},
        audio: {title: I18n("grid_editor.block_audio", "Audio"), description: hint(I18n("grid_editor.block_audio_hint", "Permits you to include an audio file.")), callback: grid_audio_builder},
        accordion: {title: I18n("grid_editor.block_accordion", "Accordion"), description: hint(I18n("grid_editor.block_accordion_hint", "Permits you to include an accordion in any column.")), callback: grid_accordion_builder},
        //gallery: {title: "Gallery", description: "Permit you to include a gallery of audio, video or image in any column.", callback: grid_gallery_builder},
    };
    //********************** end editor content options **********************//

    // A block item's label, as the block's form lists and edits it. A label of plain text reads as its
    // text ("Q & A", not "Q &amp; A"). One that holds markup - an icon, a bold word - reads as its
    // source, and so does text that spells a tag: decoded, an escaped "<img onerror=...>" would go back
    // into the block as the element it only named. Text that spells a character reference is source
    // for the same reason: "&amp;amp;" read as "&amp;" would go back as the ampersand it only named.
    // The escaping is the form's alone: what the block stores, and the public page shows, stays as it was.
    //
    // A "<" makes markup of a label only when it opens a tag of the label's own. The label is parsed
    // with an element behind it, in the inert document: "x<y" or "a < b" leaves no element but that
    // one, or takes it along into a tag that never ends or an element that is never closed, as it
    // would the markup of the block. Such a label is text the author typed, and is escaped like text.
    function label_is_markup(label){
        label = String(label);
        if(label.indexOf("<") >= 0){
            var probe = inert().createElement("div");
            probe.innerHTML = label + "<i data-grid-label-end></i>";
            // the element has to come out behind the label, not inside it: a tag the label opens and
            // never closes ("<b>News") would hold it, as it would hold the tabs behind the label
            var end = probe.lastElementChild;
            if(!end || end.tagName !== "I" || !end.hasAttribute("data-grid-label-end")) return false;
            if(probe.getElementsByTagName("*").length > 1 || /<[!?]/.test(label)) return true;
        }
        // a character reference is one the parser decodes: "&T;" in "AT&T;" names nothing and stays text
        return $.grep(label.match(/&(#\d+|#x[0-9a-f]+|[a-z][a-z0-9]*);/ig) || [], function(reference){
            var decoder = inert().createElement("div");
            decoder.innerHTML = reference;
            return decoder.textContent !== reference;
        }).length > 0;
    }
    $.fn.gridEditorLabelSource = function(element){
        element = $(element);
        if(!element.length) return "";
        var text = element.gridEditorText();
        return $.trim(!element.children().length && !label_is_markup(text) ? text : element.gridEditorMarkup());
    };
    // The other way, by the same rule: a label that holds a tag or a character reference is markup
    // source and goes into the block as it is; any other is text, and is escaped like text.
    $.fn.gridEditorLabelMarkup = function(label){
        return label_is_markup(label) ? label : $.fn.gridEditorEscapeHtml(label);
    };

    // Markup parsed in a document of its own, where parsing loads and runs nothing, with its scripts
    // kept: a grid's embed blocks carry them. jQuery's parser, so markup gets what html() gave it: a
    // table row or a cell parsed as one, a self-closed <div/> expanded. One document serves every
    // parse; the nodes are only read or moved out of it.
    var inert_document = null;
    function inert(){ return inert_document || (inert_document = document.implementation.createHTMLDocument("")); }
    function parse_nodes(markup){ return $.parseHTML(String(markup), inert(), true) || []; }
    // the elements among parsed nodes
    function elements_of(nodes){ return $(nodes).filter(function(){ return this.nodeType === 1; }); }
    // the top-level elements of markup that came from the server
    function parse_inert(markup){ return elements_of(parse_nodes($.trim(String(markup)))); }

    // Sets an element's markup without running the scripts in it. jQuery's html() evaluates every
    // inline script of what it inserts; a grid's scripts are content for the public page, where the
    // theme has loaded what they call, and have no business in the administrator's session. The
    // parsed nodes are moved in natively: the parser marked their scripts as started.
    $.fn.gridEditorInertHtml = function(markup){
        return this.each(function(){
            var target = this;
            empty_node(target);
            $.each(parse_nodes(markup == null ? "" : markup), function(){ target.appendChild(this); });
        });
    };

    // A title attribute holding a translated string, escaped: a translation holding a quote would end
    // the attribute otherwise. It is the tooltip and, for the templates entries, the heading of the
    // modal their panel opens in (open_templates_modal_on_click).
    function tooltip(key, english, data){
        return ' title="'+$.fn.gridEditorEscapeHtml(I18n(key, english, data))+'"';
    }
    // The actions of an item (a tab, a slide) in the list a block's form shows: edit it, delete it.
    $.fn.gridEditor_item_actions = function(){
        return "<a href='#' class='edit_item'"+tooltip("grid_editor.edit_item", "Edit")+"><i class='fa fa-pencil'></i></a> "+
            "<a href='#' class='del_item'"+tooltip("grid_editor.delete_item", "Delete")+"><i class='fa fa-trash'></i></a>";
    };
    // Binds the actions of the items to the list of a block form. Edit calls show_form with the row
    // of the item. Delete asks for a confirmation, then the row fades out. The Edit link goes to "#".
    // Its handler stops the link first, in case the form throws an error. A browser without the inert
    // attribute lets the keyboard click the links of a deleted row while it fades out. Both handlers
    // ignore that click, so that no edit goes to a row that is removed.
    $.fn.gridEditorBindItemActions = function(show_form){
        return this.on("click", "a.edit_item", function(e){
            e.preventDefault();
            var row = $(this).closest("tr");
            if(!row.hasClass(DELETED)) { show_form(row); }
            return false;
        }).on("click", "a.del_item", function(){
            var row = $(this).closest("tr");
            if(row.hasClass(DELETED) || !confirm(I18n("msg.confirm_del"))) { return false; }
            row.gridEditorFadeDeleted();
            return false;
        });
    };

    // Sets up a text editor with the settings of Camaleon for each textarea of a block form. The
    // forms create the text editor with tinymce.createEditor, as jQuery's tinymce() does. They do
    // not use jQuery's tinymce(), which installs the jQuery plugin of TinyMCE (see "Grid nodes"
    // above). They do not use tinymce.init, which makes its settings the global settings of TinyMCE.
    // Camaleon 2.9.4 sets up the text editors of a sorted custom field again with those global
    // settings. A form calls this when its modal starts to show. Bootstrap puts the
    // modal in the page after that, so the setup starts when the modal is shown. Until the text
    // editor is ready, the textarea is hidden, and the author does not see the markup of the block.
    // A textarea that is not in the page at the setup gets no text editor, and shows again. It
    // shows again also when TinyMCE registers no text editor for it. The text editor goes when the
    // modal of the form closes.
    $.fn.gridEditorFormEditor = function(settings){
        return this.each(function(){
            // A textarea that has a text editor keeps it. A second setup hides nothing and adds
            // no second removal: the "init" event of that text editor can have fired already.
            remove_destroyed_editor(this);
            if(form_editor_of(this)) return;
            var area = this, modal = $(area).closest(".modal"), visibility = area.style.visibility;
            var show_area = function(){ area.style.visibility = visibility; };
            var set_up = function(){
                if(!$.contains(document, area)) return show_area();
                // tinymce.init does these two steps before it creates a text editor.
                area.id = area.id || tinymce.DOM.uniqueId();
                remove_destroyed_editor(area);
                if(!form_editor_of(area)){
                    var created = tinymce.createEditor(area.id, cama_get_tinymce_settings(settings));
                    created.targetElm = area;
                    created.render();
                }
                // TinyMCE registers the text editor in createEditor, and makes it ready later.
                var text_editor = form_editor_of(area);
                if(text_editor) text_editor.on("init", show_area); else show_area();
            };
            area.style.visibility = "hidden";
            if(!modal.length || modal.hasClass("in")) set_up(); else modal.one("shown.bs.modal", set_up);
            modal.one("hidden.bs.modal", function(){
                var text_editor = form_editor_of(area);
                if(text_editor) text_editor.remove();
            });
        });
    };
    // The content of the first textarea of a set: the content of its text editor, or the value of
    // the textarea until that text editor has a body. TinyMCE registers a text editor before it makes
    // the body of that editor, and until then getContent() returns "". TinyMCE loads the content into
    // the body when it makes the body, and marks the text editor as initialized only later.
    $.fn.gridEditorFormContent = function(){
        var area = this[0];
        if(!area) return "";
        var text_editor = form_editor_of(area);
        return text_editor && text_editor.getBody() ? text_editor.getContent() : area.value;
    };
    // The setup gives the textarea an id before it creates the text editor.
    function form_editor_of(area){ return area.id ? tinymce.get(area.id) : null; }
    // Removes the text editor with the id of the textarea when its panel has no parent element: the
    // page removed the panel and kept the text editor. tinymce.init also takes such a text editor
    // out before it creates a text editor, but it does not call remove(), which saves the content.
    function remove_destroyed_editor(area){
        var text_editor = form_editor_of(area);
        if(text_editor && text_editor.initialized && !(text_editor.getContainer() || text_editor.getBody()).parentNode){
            text_editor.remove();
        }
    }

    // An error alert for a request of the editor's own; $.fn.alert lifts the loading overlay too. The
    // alert is core's modal, often the very code whose throw is being reported, and the report runs
    // inside a request's callback: thrown on from here it would make jQuery skip the callbacks still
    // to come and leave whatever sent the request busy. The browser's own alert says it then.
    function report_failure(key, english){
        var message = I18n("grid_editor."+key, english);
        try {
            $.fn.alert({type: "error", title: message});
        } catch(error) {
            if(window.console) console.error(error);
            hideLoading();
            window.alert(message);
        }
    }
    function import_failed(){ report_failure("import_failed", "The template could not be loaded."); }
    function content_unreadable(){
        report_failure("content_unreadable", "This content is marked as a grid but could not be read as a grid, so it stays in the text editor.");
    }
    function editor_failed(){
        report_failure("editor_failed", "The grid editor could not be opened, so the content stays in the text editor.");
    }

    // The templates modal swaps its content for what its requests return: the list, or the template
    // form. A signed-out or refused request is redirected and comes back as a 200 carrying the login
    // or dashboard page, so the views check a response is one of those panels before showing it.
    $.fn.gridEditor_is_templates_panel = function(res){
        return parse_inert(res).filter("#grid_table_list, #grid_template_form").length > 0;
    };
    // for those requests when they fail or return something else
    $.fn.gridEditor_request_failed = function(){
        report_failure("request_failed", "The request was not completed. Reload the page and try again.");
    };

    // What every request of the templates modal does with its answer: show it when it is one of the
    // panels, report the request when it is anything else. show(res) puts the panel where it belongs.
    $.fn.gridEditor_show_templates_panel = function(res, show){
        if(!$.fn.gridEditor_is_templates_panel(res)){
            $.fn.gridEditor_request_failed();
            return false;
        }
        // Showing the panel runs code that is not the editor's - core's modal, its listeners - inside the
        // request's own callback. A throw there would go up through jQuery, which then skips every
        // callback still to come: the overlay would stay, and whatever sent the request stay busy.
        try {
            show(res);
        } catch(error) {
            if(window.console) console.error(error);
            $.fn.gridEditor_request_failed();
            return false;
        }
        hideLoading();
        return true;
    };

    // One request at a time for whatever holds the control that sends it (the modal, the editor). The
    // loading overlay stops the mouse, not Enter on the control that keeps the focus: a second apply
    // over the first, a template saved twice. send() returns the request; nothing is sent while the
    // holder is busy.
    $.fn.gridEditor_one_request = function(holder, send){
        if(holder.data("grid_editor_request")) return;
        holder.data("grid_editor_request", true);
        showLoading();
        // A prefilter or a beforeSend of the page's runs as the request leaves, and a throw there comes
        // out of send() with no request to wait for: the holder is released and the request reported
        // here, or it would stay busy under an overlay nothing lifts.
        var request;
        try {
            request = send();
        } catch(error) {
            if(window.console) console.error(error);
            holder.removeData("grid_editor_request");
            $.fn.gridEditor_request_failed();
            return;
        }
        request.always(function(){ holder.removeData("grid_editor_request"); });
    };

    // Opens the panel a templates menu link points at - the list, the template form - in a modal.
    // Core's ajax_modal would show whatever a 200 carries, and the menu is built from what the page
    // knew when it loaded: a session gone or a permission taken away since then comes back as the
    // login or dashboard page. The panel is fetched and checked first, and only a panel is shown.
    function open_templates_modal_on_click(links, callback){
        links.each(function(){
            var link = $(this);
            // The link's title heads the modal, and is read here, as the editor wrote it: a second
            // after the page loads core gives every link of the admin a Bootstrap tooltip, which takes
            // the title out of the attribute and keeps it where that version of Bootstrap sees fit.
            var heading = link.attr("title");
            link.click(function(e){
                e.preventDefault();
                $.fn.gridEditor_one_request(link.closest(".panel_grid_editor"), function(){
                    return $.get(link.attr("href")).done(function(res){
                        $.fn.gridEditor_show_templates_panel(res, function(panel){
                            open_modal({title: heading, content: panel, callback: callback});
                        });
                    }).fail($.fn.gridEditor_request_failed);
                });
            });
        });
    }

    // What the server says the user may do with the template library. A page can hold several
    // editors (one per language of a post): while a request is under way they share it, and its
    // answer. The answer is not kept: a permission granted or taken away since is found out the next
    // time a menu is opened. cama_ajax_request spares the server the sidebar menus it builds for a
    // whole admin page.
    var abilities_request = null;
    function ask_abilities(){
        if(abilities_request) return abilities_request;
        var request = abilities_request = $.getJSON(root_url+"admin/plugins/camaleon_editor/abilities", {cama_ajax_request: true});
        // attached after the assignment: a request rejected before it left runs this at once
        request.always(function(){ if(abilities_request === request) abilities_request = null; });
        return request;
    }

    // the title a break line is saved with (data-col_title), in every admin language
    var BREAK_LINE = "Break Line";

    // The classes of a grid root. The grid editor finds its grid by the first class.
    var GRID_ROOT_CLASS = "panel_grid_body row";

    // Writes the content of the text editor into its field and triggers "change" on the field, as
    // core does when the text editor loses focus. Use it when the field must have the current
    // content immediately: at a switch of editors, or before a grid is built from the field. A post
    // in more than one language sends the content that core composed at the last "change". A switch
    // of editors does not move the focus.
    function field_follows(text_editor, field){
        text_editor.save();
        field.trigger("change");
    }

    // Returns the value of the field itself. After a script of the page loads a text editor through
    // jQuery's tinymce(), jQuery's val() returns the content of the field's text editor.
    function field_value(field){ return $(field)[0].value || ""; }

    // The names of the jQuery data that link a field and its grid editor.
    var GRID_OF_FIELD = "cama_grid_editor", FIELD_OF_GRID = "cama_grid_field";

    // Returns the grid editor of a field, if there is one. The field and its grid editor refer to
    // each other, so the grid editor is found wherever it is. A page can put an element between
    // them. A copy of the field with its jQuery data refers to the grid editor, but the grid editor
    // does not refer to the copy. A grid editor that is not in a parent element does not count.
    // A grid editor outside the page does not count for a field in the page: the author cannot see
    // that grid editor, so the field can get a new one.
    function built_grid_of(field){
        var grid = $(field).data(GRID_OF_FIELD);
        if(!grid || !grid[0].parentNode || grid.data(FIELD_OF_GRID) !== $(field)[0]) return $();
        return $.contains(document, grid[0]) || !$.contains(document, $(field)[0]) ? grid : $();
    }

    // A grid editor is hidden while the author is in the text editor. Read the display of the grid
    // editor itself: a hidden form or tab around it does not count.
    function grid_hidden(grid){ return grid[0].style.display === "none"; }

    // grid editor plugin
    // tinyEditor is the text editor of the field. If the page sets up a new text editor for the
    // field later, the grid editor works with that editor (see take_text_editor).
    var gridEditor_id = 0;
    $.fn.gridEditor = function(tinyEditor){
        // one editor per field, as jQuery's before() gave each field of a set its own
        if(this.length > 1) return this.each(function(){ $(this).gridEditor(tinyEditor); });
        var textarea = $(this);
        // If this field already has a grid editor, show that editor again and build nothing. The
        // field is not read: the "show_again" handler reads the text editor that the grid editor
        // works with.
        var built_editor = built_grid_of(textarea);
        if(built_editor.length){
            built_editor.triggerHandler("show_again");
            return textarea;
        }
        // Content marked as a grid that cannot be read as one stays in the text editor: shown as an
        // empty grid, its first change would be auto-saved over the content nobody got to see.
        var saved_body = null;
        var saved_content = field_value(textarea);
        if($.fn.isGridEditorContent(saved_content)){
            saved_body = parse_grid_body(saved_content, true);
            if(!saved_body){
                content_unreadable();
                return textarea;
            }
        }
        // The content that a save stores while the grid editor is visible. Until the first
        // auto_save, it is the content that the grid was built from. After that, it is the last
        // export. A grid opened on other content has no export (null) until its first auto_save.
        // Until then, a save stores the content of the text editor.
        var exported = saved_body ? saved_content : null;
        // The content of the text editor, and the markup of its document, when the author left the
        // grid editor.
        var left_with = null, left_with_body = null;
        gridEditor_id ++;
        var tinymce_panel = $(tinyEditor.editorContainer).hide();
        var editor_id = "grid_editor_"+gridEditor_id;
        var tpl_rows = "";
        $.each({6: 50, 4: 33, 3: 25, 2: 16, 8: 66, 9: 75, 12: 100}, function(k, val){ tpl_rows += '<div class="" data-col="'+k+'"'+tooltip("grid_editor.col_block_title", "Insert a column block with %{width}% of width.", {width: val})+' data-col_title="'+val+'%"><div class="grid_sortable_items"></div></div>'; });

        // break line
        tpl_rows += '<div class="clearfix"'+tooltip("grid_editor.break_line_title", "Insert a break line to have ordered column blocks.")+' data-col_title="'+BREAK_LINE+'" data-col="12"></div>' + $.fn.gridEditor_extra_rows.join("");

        // tpl options
        var tpl_options = "";
        $.each($.fn.gridEditor_options, function(key, item){ tpl_options += '<div class="" data-kind="'+key+'" title="'+item["description"]+'"><div class="grid_item_content grid_item_'+key+'"></div></div>'; });

        // Saving a template needs the template-management permission. The page says whether the user
        // holds it; on a page that loaded the editor without saying, the entry is built hidden and the
        // server is asked, so nobody is offered an action they would be refused and nobody entitled
        // to it loses it to a missing variable.
        var can_manage_templates = window.cama_grid_editor_can_manage_templates;
        // only the two literals are a declaration; null, 1 or "true" from a hand-written page is not one
        if(can_manage_templates !== true && can_manage_templates !== false) can_manage_templates = undefined;
        // declared a manager: the entry; declared not one: no entry; not declared: the entry, held back
        var save_template_entry = "";
        if(can_manage_templates !== false){
            save_template_entry = '<li class="'+(can_manage_templates ? '' : 'hidden')+'"><a class="new_template"'+tooltip("grid_editor.save_tpl_title", "New template")+' href = "'+root_url+'/admin/plugins/camaleon_editor/grid_editor/new" >'+I18n("grid_editor.save_tpl", "Save as template")+'</a></li >';
        }

        // the entry that opens the style settings: of the whole grid in the menu, of a block or a
        // content element in its dropdown
        var style_settings_entry = "<li><a class='grid_style_settings'"+tooltip("grid_editor.style_settings_title", "Style settings")+" href='#'><i class='fa fa-paint-brush'></i> "+I18n("button.settings")+"</a></li>";

        // template grid editor
        // Every I18n("grid_editor...") call of the editor passes the English string as its default:
        // the page holds the strings of the admin language alone, and in a language the plugin does
        // not ship core's helper would answer with the titleized key, "List" or "Clear Editor".
        var editor = $("<div class='panel_grid_editor' id='"+editor_id+"'>"+
            "<div class='grid_editor_menu'>"+
            "<ul class='nav nav-tabs'>"+
            "<li class='active'><a href='#grid_columns_"+gridEditor_id+"' role='tab' data-toggle='tab'><i class='fa fa-th-list'></i> "+I18n("grid_editor.blocks", "Blocks")+"</a></li>"+
            "<li class=''><a href='#grid_contents_"+gridEditor_id+"' role='tab' data-toggle='tab'><i class='fa fa-table'></i> "+I18n("grid_editor.contents", "Content Elements")+"</a></li>"+
            '<li>' +
            '<a class="dropdown-toggle" href="#" type="button" data-toggle="dropdown" aria-haspopup="true" aria-expanded="false">'+I18n("grid_editor.templates", "Templates")+' <span class="caret"></span> </a>'+
            '<ul class="dropdown-menu" aria-labelledby="dropdownMenu1"> ' +
            '<li><a class="list_templates"'+tooltip("grid_editor.list_title", "Grid templates")+' href = "'+root_url+'admin/plugins/camaleon_editor/grid_editor" >'+I18n("grid_editor.list", "List of templates")+'</a></li >'+
            save_template_entry+
            style_settings_entry+
            '</ul> ' +
            '</li>'+
            "<li class=''><a href='#' class='clear'><i class='fa fa-trash'></i>  "+I18n("grid_editor.clear", "Clear")+"</a></li>"+
            "<li class=''><a href='#' class='toggle_panel_grid'><i class='fa fa-share'></i>  "+I18n("grid_editor.text_editor", "Text Editor")+"</a></li>"+
            "<li class='pull-right'><label style='margin: 0px;'><input class='toggle_preview_grid' type='checkbox'/> "+I18n("grid_editor.preview", "Preview")+"</label><br><label style='margin: 0px;'><input class='toggle_fullscreen_grid' type='checkbox'/> "+I18n("grid_editor.fullscreen", "Fullscreen")+"</label></li>"+
            "</ul>"+
            "<div class='tab-content'>"+
            "<div role='tabpanel' class='tab-pane active' id='grid_columns_"+gridEditor_id+"'> "+
            '<p class="text-info">'+I18n("grid_editor.blocks_hint", "Drag and drop these blocks (Column Blocks) into the area below.")+'</p>'+
            tpl_rows+
            " </div>"+
            "<div role='tabpanel' class='tab-pane' id='grid_contents_"+gridEditor_id+"'>"+
            '<p class="text-info">'+I18n("grid_editor.contents_hint", "Drag and drop these blocks (Content Blocks) into any Column Block.")+'</p>'+
            tpl_options+
            "</div>"+
            "</div>"+
            "</div>"+
            "<div class='panel_grid_body_w'><div class='"+GRID_ROOT_CLASS+"'></div></div>"+
            "</div>");

        // The editor's grid: the root its own wrapper holds, and that one alone. A block may hold grid
        // markup of its own - pasted in, or applied with a template - which is that block's content:
        // found by class anywhere under the editor, it would be parsed, styled, emptied and made
        // sortable along with the grid, and saved with the editor's chrome in it.
        var GRID_ROOT = "#"+editor_id+" > .panel_grid_body_w > .panel_grid_body"; // for the widgets that take a selector
        function grid_root(editor){ return $(editor).children(".panel_grid_body_w").children(".panel_grid_body"); }
        // The markup of the editor makes this root, and no path removes it or its class
        // "panel_grid_body". For this reason, the code reads grid_root(editor)[0] with no guard. The
        // design keeps no guard: if the root goes, a TypeError shows the bug at once.

        // grid editor export
        function export_content(editor){
            var container = grid_root(editor).clone();
            container.children("."+DELETED).gridEditorRemove();
            container.children().each(function(){
                var col = $(this).removeClass("drg_column btn-default btn ui-draggable ui-draggable-handle ui-draggable-dragging ui-sortable-handle");
                col.children(".header_box").gridEditorRemove();
                // the column's own area and blocks: what a block holds is content, chrome-like names included
                var area = col.children(".grid_sortable_items").removeClass("ui-sortable");
                area.children("."+DELETED).gridEditorRemove();
                area.children().each(function(){ //contents
                    $(this).removeClass("drg_item btn-default btn ui-draggable ui-draggable-dragging ui-sortable-handle ui-draggable-handle").children(".header_box").gridEditorRemove();
                });
                give_id_back(area);
            });
            give_id_back(container);
            var res = container[0].outerHTML;
            container.gridEditorRemove();
            return res;
        }

        // The grid body in a fetched template or in saved post content, or null when there is none. A refused or signed
        // out request is redirected, and the request follows it to a 200: without this check the
        // dashboard or login page would be written into the grid and auto-saved over the post content.
        // whole: for saved post content, which has to be the grid and nothing else - see below
        function parse_grid_body(res, whole){
            var nodes = parse_nodes($.trim($.fn.skipGridEditorLibraries(String(res))));
            var elements = elements_of(nodes);
            var bodies = elements.filter(".panel_grid_body");
            // The editor holds one grid. Content with several would open as its first alone, and lose the
            // rest at the next auto_save: it is not read at all, which leaves it where it is.
            if(bodies.length > 1) return null;
            var body = bodies.first();
            // A template stored by other means may wrap its columns in a plain element of any kind, or hold
            // its grid body inside the editor's own wrapper. A page is told apart by what only a page's
            // head leaves at the top level - a title, a base, the charset or the csrf token - and not by a
            // link or a meta of another kind, which a template may well start with.
            if(!body.length && !elements.filter("title, base, meta[charset], meta[name='csrf-token']").length){
                // the outermost ones: grid markup inside a grid's block is that block's content, as it
                // is for a grid body at the top level
                var nested = elements.find(".panel_grid_body").filter(function(){ return !$(this).parents(".panel_grid_body").length; });
                if(nested.length > 1) return null; // several grids again, further down
                body = nested.first();
                // a plain element counts as a grid by what it holds, columns: any other - a block of
                // prose, an error message, a marker that was not taken off - is not one
                if(!body.length){
                    var wrappers = elements.filter(function(){ return $(this).children("[data-col]").length > 0; });
                    if(wrappers.length > 1) return null; // several grids once more, in plain wrappers
                    body = wrappers.first();
                }
            }
            if(!body.length) return null;
            // A template is applied for its grid, and what trails it is let go. Saved content is another
            // matter: the editor saves the grid alone, so anything beside it - a paragraph after the grid, a
            // stylesheet link before it - would go at the first auto_save. Such content is not read as a grid.
            // Beside it at any depth: a grid inside a wrapper has siblings there as well.
            if(whole){
                var level = nodes;
                for(var within = body[0]; within; within = within.parentNode){
                    if($.inArray(within, nodes) >= 0) break;
                    level = level.concat($.makeArray(within.parentNode.childNodes));
                }
                if($.grep(level, function(node){ return !holds(node, body[0]) && carries_content(node); }).length) return null;
            }
            return body;
        }
        function holds(node, element){ return node === element || (node.nodeType === 1 && $.contains(node, element)); }
        // what a text editor leaves around a block counts for nothing: blank text, a comment, a br, and a
        // p, div or span that holds nothing but those - "<p><br></p>" is an empty paragraph too
        function carries_content(node){
            if(node.nodeType === 3) return $.trim(node.nodeValue) !== "";
            if(node.nodeType !== 1) return false;
            if(node.tagName === "BR") return false;
            if(!/^(P|DIV|SPAN)$/.test(node.tagName)) return true;
            return $.grep(node.childNodes, function(child){ return carries_content(child); }).length > 0;
        }

        // the style of the whole grid (Templates > Settings) lives on the grid's root, not inside it
        var GRID_STYLE_ATTRIBUTES = ["style", "data-style"];
        function grid_style(root){
            var style = {};
            $.each(GRID_STYLE_ATTRIBUTES, function(_index, name){ style[name] = root.attr(name); });
            return style;
        }
        function set_grid_style(grid, style){
            $.each(GRID_STYLE_ATTRIBUTES, function(_index, name){
                if(style[name] === undefined) grid.removeAttr(name); else grid.attr(name, style[name]);
            });
        }

        // The saved grid root used to be swapped in whole, so whatever a theme hook or a hand edit left on
        // it - an id, a class, a data attribute the public page styles by - came back out on the next
        // save. Now that the editor keeps its own root, those are carried over to it. They go over as
        // copies of their nodes: the HTML parser keeps attribute names that setAttribute refuses.
        function keep_root_attributes(grid, root){
            $.each(root[0].attributes, function(_index, attribute){
                // the saved classes as they are - a root saved without "row" does not get it back - plus
                // the one the editor finds its grid by
                if(attribute.name === "class") grid.attr("class", attribute.value).addClass("panel_grid_body");
                else if($.inArray(attribute.name, GRID_STYLE_ATTRIBUTES) < 0) grid[0].setAttributeNode(document.importNode(attribute, true));
            });
            keep_id_aside(grid);
        }

        // jQuery UI puts the copy of a palette entry into a sortable with jQuery's appendTo(), which
        // calls append(). The jQuery plugin of TinyMCE changes append() for an element that carries
        // the id of a text editor (see "Grid nodes"), and the copy then goes into no sortable. For
        // this reason, the root and the area of each column keep their id in KEPT_ID while the grid
        // is edited. The export gives the id back. An attribute with the name KEPT_ID in the content
        // goes, because the export would make an id of it.
        var KEPT_ID = "data-grid-editor-kept-id";
        function keep_id_aside(elements){
            rename_attribute(elements, "id", KEPT_ID);
        }
        function give_id_back(elements){
            rename_attribute(elements, KEPT_ID, "id");
        }
        // Gives the attribute `from` of each element the name `to`, at the same place among the
        // attributes. First, the function removes the attribute with the name `to`. It moves the
        // other attributes as nodes: the HTML parser keeps attribute names that setAttribute
        // refuses, for example "=x" in <div =x="1">.
        function rename_attribute(elements, from, to){
            elements.each(function(){
                var element = this, attributes = $.makeArray(element.attributes);
                if(!element.hasAttribute(from) && !element.hasAttribute(to)) return;
                $.each(attributes, function(_index, attribute){ element.removeAttributeNode(attribute); });
                $.each(attributes, function(_index, attribute){
                    if(attribute.name === to) return;
                    if(attribute.name === from){
                        var renamed = element.ownerDocument.createAttribute(to);
                        renamed.value = attribute.value;
                        attribute = renamed;
                    }
                    element.setAttributeNode(attribute);
                });
            });
        }

        // Fills the grid from a parsed grid root: the root's style when it has one, then its markup. A
        // root without a style - a template saved from a grid nobody styled - says nothing about the
        // style of the grid it goes into, which stays.
        function fill_grid(grid, root){
            var style = grid_style(root);
            var styled = $.grep(GRID_STYLE_ATTRIBUTES, function(name){ return style[name] !== undefined; }).length > 0;
            if(styled) set_grid_style(grid, style);
            // The parsed nodes are moved in natively rather than serialised and parsed a second time.
            // Their scripts stay inert: the parser marked them as started, and no jQuery insertion, which
            // would evaluate them, is involved. The grid is empty here: a new editor, or contents set aside.
            while(root[0].firstChild) grid[0].appendChild(root[0].firstChild);
        }

        // grid editor parser to recover from saved content
        function parse_content(editor){
            grid_root(editor).children("div").each(function(){ var col = parse_content_column($(this)); });
            return editor;
        }

        // Builds the grid from the root of stored content: the attributes of the root, its style
        // and its markup, then the headers and menus. The grid is filled from markup. Live nodes
        // are not inserted, because they run the scripts of the content.
        function grid_from(root){
            var grid = grid_root(editor);
            keep_root_attributes(grid, root);
            fill_grid(grid, root);
            parse_content(editor);
        }

        // What heads a column: the title saved with it, its width. A break line's saved title is its
        // English name, in whatever admin language it was added: the content keeps it as it is, and
        // the editor shows it in the admin language.
        function column_title(column){
            var title = column.attr("data-col_title") || "";
            return title === BREAK_LINE ? I18n("grid_editor.break_line", "Break Line") : title;
        }

        // Tells if a column or block has its options menu. A palette entry is parsed without a menu
        // (skip_options). A copy dropped from the palette gets its menu one time, when its sort
        // ends. The columns and blocks of a rebuilt grid, and clones, already have a menu.
        function has_menu(element){
            return element.children(".header_box").children(".dropdown").length > 0;
        }

        // parse column editor
        // column: content element
        // skip_options: boolean to add drodown options
        function parse_content_column(column, skip_options){
            // the title comes from stored content: it goes in as text, never as markup
            var html = $('<div class="header_box"><a><i class="fa fa-stop"></i> </a></div>');
            html.children("a").append(document.createTextNode(column_title(column)));
            var options = "<div class='dropdown'>" +
                "<a class='dropdown-toggle' data-toggle='dropdown'>&nbsp; <span class='caret'></span></a>" +
                "<ul class='dropdown-menu auto_with pull-right' role='menu'>"+
                "<li><a class='grid_col_remove' href='#'><i class='fa fa-trash-o'></i> "+I18n("button.delete")+"</a></li>"+
                "<li><a class='grid_col_clone' href='#'><i class='fa fa-copy'></i> "+I18n("button.clone")+"</a></li>"+
                style_settings_entry+
                "</ul>"+
                "</div>" ;
            column.addClass("drg_column btn btn-default");
            if(column.children(".header_box").length == 0) column[0].insertBefore(html[0], column[0].firstChild);
            if(!skip_options){
                // the column's own header, area and blocks: a block may hold grid markup of its own
                column.children('.header_box').each(function(){ this.insertAdjacentHTML("beforeend", options); });
                keep_id_aside(column.children(".grid_sortable_items"));
                grid_content_manager(column.children(".grid_sortable_items"));
                column.children(".grid_sortable_items").children().each(function(){ //contents
                    parse_content_content($(this));
                });
            }
            column;
        }

        // The registry entry of a block's kind, or null for a kind no script registers. An entry is the
        // registry's own: a kind named like something every object carries ("constructor") has none.
        function registered_kind(block){
            var key = block.attr("data-kind");
            return Object.prototype.hasOwnProperty.call($.fn.gridEditor_options, key) ? $.fn.gridEditor_options[key] : null;
        }

        // parse column editor
        // content: content element
        // skip_options: boolean to add drodown options
        function parse_content_content(content, skip_options){
            // a block of a kind no script registers - its plugin gone - has no name
            var kind = registered_kind(content);
            var t = kind ? kind.title : I18n("grid_editor.block_unknown", "unknown");
            var html = '<div class="header_box">'+
                '<a><i class="fa fa-keyboard-o"></i> '+ t +'</a>'+
                '</div>';
            var options = "<div class='dropdown'>" +
                "<a class='dropdown-toggle' data-toggle='dropdown'>&nbsp; <span class='caret'></span></a>" +
                "<ul class='dropdown-menu auto_with pull-right' role='menu'>"+
                "<li><a class='grid_content_remove' href='#'><i class='fa fa-trash-o'></i> "+I18n("button.delete")+"</a></li>"+
                "<li><a class='grid_content_clone' href='#'><i class='fa fa-copy'></i> "+I18n("button.clone")+"</a></li>"+
                "<li><a class='grid_content_edit' href='#'><i class='fa fa-pencil'></i> "+I18n("button.edit")+"</a></li>"+
                style_settings_entry+
                "</ul>"+
                "</div>";
            content.addClass("drg_item btn btn-default");
            // The header is parsed in a div. A block can be a script or an iframe, and in such an
            // element the browser reads markup as text, which the export keeps.
            if(content.children(".header_box").length == 0) content[0].insertBefore($(html)[0], content[0].firstChild);
            if(!skip_options){
                content.children('.header_box').each(function(){ this.insertAdjacentHTML("beforeend", options); });
            }
            // save used libraries
            // TODO: finish or retire the list of libraries a grid uses, a design of the plugin's first
            // commit that neither end completed.
            // The plan, as the code shows it: a kind declares libraries: [...] in the registry, names of
            // Camaleon asset libraries; this line collects those of the kinds in use; auto_save writes
            // them into the marker, [grid_editor data='a,b']; and on the public page the grid_editor
            // shortcode (camaleon_editor_front in main_helper.rb) loads them, so a block's front-end
            // assets arrive only where the block is used.
            // What happens: the merge takes the registry entry itself, an object with no length, so it
            // adds nothing and data is always empty; and the shortcode ignores its attributes and loads
            // the plugin's stylesheet alone. The marker still tells a grid from other content
            // (isGridEditorContent) and brings that stylesheet in: only the list is dead.
            // To finish it: merge kind.libraries, each name once, into a list built for each save - this
            // array is shared by every editor of the page and never emptied - and have the shortcode
            // load what data names. To retire it: drop this line and the libraries keys of the
            // registry, and keep data='' in the marker so saved content stays as it is;
            // $.fn.gridEditor_libraries is public, so another plugin may read it.
            $.fn.gridEditor_libraries = $.merge($.fn.gridEditor_libraries, kind || {})
            content;
        }

        // add editor menu actions
        function do_editor_menus(editor){
            // toggle editor menus
            editor.find(".grid_editor_menu .toggle_panel_grid").click(function(e){
                // Stop the link first, in case the switch throws an error.
                e.preventDefault();
                if(!confirm(I18n("grid_editor.toggle_editor", "Are you sure to leave this editor?"))) return false;
                // Show the text editor before its content is read or written. If a listener of the
                // editor throws an error at a read, the author sees the text editor, not two hidden
                // editors. While the grid editor is hidden, the text editor returns its own content
                // (see the GetContent listener).
                editor.hide();
                tinymce_panel.show();
                // Give the text editor its backup: the content from before the grid, or other
                // content that the author wrote there later. With an empty backup, the text editor
                // keeps the grid export, and the author can edit the grid as markup. This applies
                // to a grid made on an empty post, or kept after the author emptied the text
                // editor.
                if(editor.data("tiny_backup")) tinyEditor.setContent(editor.data("tiny_backup"));
                left_with = tinyEditor.getContent();
                left_with_body = tinyEditor.getBody().innerHTML;
                field_follows(tinyEditor, textarea);
                return false;
            });
            editor.find(".grid_editor_menu .clear").click(function(e){
                // Stop the link first, in case an export listener throws an error.
                e.preventDefault();
                if(!confirm(I18n("grid_editor.clear_editor", "Are you sure to clear the editor?"))) return false;
                empty_node(grid_root(editor)[0]);
                editor.trigger("auto_save");
                return false;
            });
            // toggle preview
            editor.find(".grid_editor_menu .toggle_preview_grid").change(function(){
                if($(this).is(":checked"))
                    editor.addClass("preview_mode");
                else
                    editor.removeClass("preview_mode");
            });
            // main style
            editor.find(".grid_editor_menu .grid_style_settings").click(function(e){
                e.preventDefault();
                grid_style_setting(grid_root(editor), editor, grid_root(editor));
            });
            // toggle fullscreen
            //$(window).unbind("resize.cama_editor").on("resize.cama_editor", function(){ if(editor.hasClass("fullscreen_mode")){ editor.find(".panel_grid_body").height($(window).height()-editor.find(".grid_editor_menu").height()); } });
            editor.find(".grid_editor_menu .toggle_fullscreen_grid").change(function(){
                if($(this).is(":checked")) editor.addClass("fullscreen_mode");
                else editor.removeClass("fullscreen_mode");
                //$(window).trigger("resize");
            });

            // modal with available templates
            open_templates_modal_on_click(editor.find(".grid_editor_menu .list_templates"), function(modal){
                // The link goes nowhere (its url travels as data) and every path returns false. A failure
                // leaves the list open, so another template can be picked.
                modal.on("click", ".import_item", function(){
                    var url = $(this).attr("data-url");
                    // one apply at a time, and no prompt for one that would not be sent
                    if(modal.data("grid_editor_request") || !confirm($(this).attr("data-message"))) return false;
                    $.fn.gridEditor_one_request(modal, function(){ return $.get(url, function(res){
                        var grid = grid_root(editor), previous = null, applied = false;
                        // everything from reading the response on runs under the finally that lifts the overlay
                        try {
                            var template_body = parse_grid_body(res);
                            if(!template_body) return import_failed();
                            // keep the current grid, to restore it if the rebuild fails
                            previous = set_aside(grid);
                            fill_grid(grid, template_body);
                            parse_content(editor); // recover saved content
                            editor.trigger("auto_save");
                            applied = true;
                        } catch(error) {
                            // A parser or an auto_save listener threw part-way: a half-built grid that the post content
                            // may not match is worse than no template, so the grid goes back to what it was. The way
                            // back is guarded too: whatever it hits, the failure still gets reported.
                            try {
                                if(previous){
                                    previous.restore();
                                    editor.trigger("auto_save");
                                }
                            } catch(restore_error) { if(window.console) console.error(restore_error); }
                            if(window.console) console.error(error);
                            import_failed();
                        } finally {
                            // whatever happened above, the overlay must not outlive it
                            hideLoading();
                        }
                        if(!applied) return;
                        // After the guard, nothing can undo the applied template. Release the grid
                        // that was kept for a rollback. Close the list only now, because each
                        // failure leaves it open. An error from a listener of the modal is not a
                        // failure of the apply.
                        previous.release();
                        try { modal.modal("hide"); } catch(error) { if(window.console) console.error(error); }
                    }).fail(import_failed); });
                    return false;
                });
            });

            // Asked when the Templates menu is opened, the moment the answer matters. Anything but a plain
            // yes - a refusal, a redirect to the login page, a failed request - hides the entry, or leaves it hidden.
            if(can_manage_templates === undefined) editor.find(".grid_editor_menu .dropdown-toggle").on("click", function(){
                // this runs before Bootstrap's own handler: a menu still marked open is being closed
                if($(this).parent().hasClass("open")) return;
                var entry = editor.find(".grid_editor_menu .new_template").parent();
                ask_abilities().done(function(abilities){
                    entry.toggleClass("hidden", !(abilities && abilities.manage_templates === true));
                }).fail(function(){ entry.addClass("hidden"); });
            });

            // save as a new template
            open_templates_modal_on_click(editor.find(".grid_editor_menu .new_template"), function(modal){
                modal.find("textarea").val(export_content(editor));
            });

            // parse menu options
            editor.find("#grid_columns_"+gridEditor_id).children("div").each(function(){ parse_content_column($(this), true) });
            editor.find("#grid_contents_"+gridEditor_id).children("div").each(function(){ parse_content_content($(this), true) });

            // tooltips
            editor.find(".grid_editor_menu .drg_item, .grid_editor_menu .drg_column").tooltip();

            // if saved content is a grid_editor content, then rebuilt or recover this content
            if(saved_body){
                grid_from(saved_body);
            }else{
                editor.data("tiny_backup", tinyEditor.getContent())
            }

            // trigger auto save changes
            // Write the field directly, as field_value reads it. After a script of the page loads a
            // text editor through jQuery's tinymce(), jQuery's val() gives the export to the text
            // editor again and does not change the field.
            editor.bind("auto_save", function(){
                var txt = exported = "<div>[grid_editor data='"+$.fn.gridEditor_libraries.join(",")+"']</div>"+export_content($(this));
                tinyEditor.setContent(txt);
                textarea[0].value = txt;
                textarea.trigger("change_in");
            });

            // The registry entry of a block's kind, when it has a builder: the form the block is edited
            // in. A block of a kind no script registers - its plugin gone - has none, so its menu offers
            // no Edit. The registry is read as the menu opens and as Edit is clicked, not as the grid
            // is rebuilt: a script may register its kind after that.
            function editable_kind(block){
                var kind = registered_kind(block);
                return kind && $.isFunction(kind.callback) ? kind : null;
            }

            // Deletes a block or column. The element fades out, and stays in the grid until the
            // fade ends. A mark removes it from each export, and the grid is exported at the click.
            // A later export lets a save during the fade store the element. While it fades out, the
            // element is inert: no second delete, and no clone with the mark. A column that
            // fades out accepts no dropped block, because the block goes with the column. The fade
            // starts before the export, in case an export listener throws an error.
            function fade_out_of_grid(element){
                element.children(".grid_sortable_items").filter(":ui-sortable").sortable("disable");
                element.gridEditorFadeDeleted();
                editor.trigger("auto_save");
            }

            // A browser without the inert attribute lets the keyboard click the links and menu
            // toggles of a block or column that fades out. This handler runs before the options
            // below and ignores that click: no second delete, and no clone with the mark.
            grid_root(editor).on("click", "."+DELETED+" a, ."+DELETED+" .dropdown-toggle", function(e){
                e.preventDefault();
                e.stopImmediatePropagation();
                return false;
            });

            // Block options. Each is a link to "#", and each handler stops the link first. The
            // column options below do the same. The menu toggle at the end of this chain is not a
            // link.
            grid_root(editor).on("click", '.drg_item .grid_content_remove', function (e) {
                e.preventDefault();
                if(confirm(I18n("grid_editor.del_content", "Are you sure to delete this content?"))) {
                    fade_out_of_grid(jQuery(this).closest(".drg_item"));
                }
            }).on("click", '.drg_item .grid_content_clone', function (e) {
                e.preventDefault();
                var widget = jQuery(this).closest(".drg_item");
                var widget_clone = widget.clone();
                widget.after(widget_clone);
                editor.trigger("auto_save");
            }).on("click", '.drg_item .grid_content_edit', function (e) {
                e.preventDefault();
                var panel_content = $(this).closest(".drg_item");
                var kind = editable_kind(panel_content);
                if(kind) kind.callback(panel_content.children(".grid_item_content"), editor);
            }).on("click", "a.grid_style_settings", function(e){
                e.preventDefault();
                grid_style_setting($(this), editor);
            }).on("click", ".drg_item > .header_box .dropdown-toggle", function(){
                // this runs before Bootstrap's own handler opens the menu
                var edit_entry = $(this).next(".dropdown-menu").find(".grid_content_edit").parent();
                edit_entry.toggleClass("hidden", !editable_kind($(this).closest(".drg_item")));
            });

            // column dropdown options
            grid_root(editor).on("click", '.grid_col_remove', function (e) {
                e.preventDefault();
                if(confirm(I18n("grid_editor.del_block", "Are you sure to delete this block?"))){
                    fade_out_of_grid(jQuery(this).closest(".drg_column"));
                }
            }).on("click", '.grid_col_clone', function (e) {
                e.preventDefault();
                var widget = jQuery(this).closest(".drg_column");
                var widget_clone = widget.clone();
                // Remove the copy of a block that still fades out: the copy does not fade.
                widget_clone.children(".grid_sortable_items").children("."+DELETED).gridEditorRemove();
                widget.after(widget_clone);
                grid_content_manager(widget_clone.children(".grid_sortable_items"));
                editor.trigger("auto_save");
            });

            //// autosave changes
            //var time_control;
            //$('.panel_grid_body', editor).bind("DOMSubtreeModified",function(){
            //    var thiss = $(this);
            //    if(time_control) clearTimeout(time_control);
            //    time_control = setTimeout(function(){ editor.trigger("auto_save"); }, 5000);
            //});
        }

        // Rebuilding saved content runs the same parsers an applied template goes through, and the text
        // editor is hidden by now with the grid editor not in the page yet: a throw here would leave
        // neither. The content then stays in the text editor, like content that could not be read at all.
        try {
            do_editor_menus(editor);
        } catch(error) {
            // Either way the half-built editor goes, the text editor comes back, and the author is told:
            // thrown on, the error would reach only the text editor's button, which shows nothing to the
            // author who has just confirmed the switch. Over ordinary content it is none of the content's doing.
            editor.gridEditorRemove();
            tinymce_panel.show();
            if(window.console) console.error(error);
            if(saved_body) content_unreadable(); else editor_failed();
            return textarea;
        }
        // The grid editor goes before the panel of the field's text editor, and the field stays
        // immediately after that panel. While the author drags a custom field group, Camaleon
        // removes the text editors of the group and sets them up again at the drop. Camaleon 2.9.4
        // takes the element after the panel of a text editor for the field of that editor.
        // The grid editor goes immediately before the field in these cases:
        // - The field has no text editor of its own.
        // - The text editor has no panel, because the page removed it.
        // - An element is between the panel and the field.
        // The insert is native, because jQuery's before() runs the scripts of a grid that is built
        // again from saved content. A field that has no parent element gets no grid editor, as with
        // jQuery's before().
        var place = tinymce_panel.length && textarea.prev()[0] === tinymce_panel[0] ? tinymce_panel[0] : textarea[0];
        if(place.parentNode){
            place.parentNode.insertBefore(editor[0], place);
            textarea.data(GRID_OF_FIELD, editor);
            editor.data(FIELD_OF_GRID, textarea[0]);
        }

        // The field has a second writer. Core writes the content of the text editor into the field
        // when the text editor loses focus, with each draft and at submit. The text editor does not
        // serialize the export as the grid editor exports it: it changes <b> and rgb(), and
        // flattens bare table rows. (It keeps scripts: see keep_scripts.)
        // For this reason, while the grid editor is visible, each read of the text editor's content
        // as HTML returns the export. The text editor returns its own content:
        // - for a read of its text, its raw content or a selection
        // - while the grid has no export (see exported)
        // - while the grid editor is hidden
        function answer_with_export(e){
            var grid_shown = $.contains(document, editor[0]) && !grid_hidden(editor);
            if(exported !== null && grid_shown && e.format === "html" && !e.selection) e.content = exported;
        }
        tinyEditor.on("GetContent", answer_with_export);

        // The page can remove the text editor of the field and set up a new one while the grid
        // editor stays. Camaleon does this for the text editors of a custom field group that the
        // author sorts. From then on, the grid editor works with the new text editor. A read of
        // that editor returns the export, a grid change goes to it, and the Text Editor link shows
        // its panel. The author stays in the editor that was visible:
        // - While the grid editor is visible, the panel of the new text editor is hidden. The new
        //   text editor gets the export as its content, as after an auto_save, whatever it read
        //   from the field. The field is not written here: each save of the text editor writes
        //   the export. A grid that has no export leaves the new text editor its content.
        // - While the grid editor is hidden, the new text editor keeps the content that it read
        //   from the field. A text editor writes its content into its field when the page removes
        //   it, so this is the content that the author left. left_with and the backup stay. When
        //   the author comes back, show_again compares the new content with left_with as before.
        function take_text_editor(text_editor){
            tinyEditor.off("GetContent", answer_with_export);
            tinyEditor = text_editor;
            tinyEditor.on("GetContent", answer_with_export);
            tinymce_panel = $(tinyEditor.editorContainer);
            if(grid_hidden(editor)) return;
            tinymce_panel.hide();
            if(exported !== null) tinyEditor.setContent(exported);
        }
        // The grid editor takes a new text editor of its field. It also takes a new text editor
        // that replaces the removed text editor that it works with. That editor can be the text
        // editor of another field: a field that has no text editor of its own can use one.
        editor.bind("text_editor_made_again", function(_event, text_editor){
            var of_its_field = built_grid_of(text_editor.targetElm)[0] === editor[0];
            var replaces_its_editor = tinyEditor.removed && tinyEditor.id === text_editor.id;
            if(of_its_field || replaces_its_editor) take_text_editor(text_editor);
        });

        // Keeps the current grid while a new grid replaces it (a template is applied, or the grid
        // is built again from the text editor), in case the build throws an error. It keeps the
        // nodes with their handlers and widgets, and the attributes of the root. restore() puts the
        // grid back. release() removes the kept nodes when the new grid is complete. Without
        // release(), jQuery's data store holds them until the page unloads.
        function set_aside(grid){
            var contents = grid.contents().detach(), attributes = attributes_of(grid);
            return {
                restore: function(){
                    empty_node(grid[0]);
                    set_attributes(grid, attributes);
                    // The kept nodes go back natively, as fill_grid moves nodes in. The browser does
                    // not run a script that it inserted or parsed before.
                    contents.each(function(){ grid[0].appendChild(this); });
                },
                release: function(){ contents.gridEditorRemove(); }
            };
        }

        // Builds the grid again from a grid root parsed from the text editor's content: its
        // attributes, its style and its columns. If a parser throws an error, the previous grid
        // comes back complete, because a partial grid is worse. Returns false in that case.
        function rebuild_grid(body){
            var grid = grid_root(editor);
            var previous = set_aside(grid);
            try {
                // The same sequence as the first build: the class of the root, then the attributes
                // of the content root, then the class that the sortable keeps on its root.
                set_attributes(grid, [{name: "class", value: GRID_ROOT_CLASS}]);
                grid_from(body);
                grid.addClass("ui-sortable");
            } catch(error) {
                if(window.console) console.error(error);
                previous.restore();
                return false;
            }
            previous.release();
            return true;
        }
        // The attributes of an element, as copies of their nodes.
        function attributes_of(element){
            return $.map(element[0].attributes, function(attribute){ return attribute.cloneNode(true); });
        }
        // Gives an element the attributes of a list in place of its own. An item of the list is a node
        // from attributes_of, or a {name, value} pair whose name setAttribute accepts.
        function set_attributes(element, attributes){
            var node = element[0];
            $.each($.makeArray(node.attributes), function(_index, attribute){ node.removeAttributeNode(attribute); });
            $.each(attributes, function(_index, attribute){
                if(attribute.cloneNode) node.setAttributeNode(attribute.cloneNode(true));
                else node.setAttribute(attribute.name, attribute.value);
            });
        }

        // Applies the content that the author changed in the text editor, which is newer than the
        // grid. Returns false if the author must stay in the text editor.
        // - A grid: the grid is built again from it. A save stores that content until the next
        //   auto_save.
        // - Content with the grid marker that does not parse as a grid: it stays in the text
        //   editor, as when the post opens.
        // - Other content: there is no grid to build. The grid stays as the author left it, and a
        //   save stores the grid. The content becomes the backup of the text editor, which gets it
        //   back when the author goes there again.
        function follow_text_editor(content){
            if(!$.fn.isGridEditorContent(content)){
                editor.data("tiny_backup", content);
                return true;
            }
            var body = parse_grid_body(content, true);
            if(!body || !rebuild_grid(body)){
                content_unreadable();
                return false;
            }
            exported = content;
            // the content from before the grid is no longer the backup of the text editor
            editor.removeData("tiny_backup");
            return true;
        }

        // The author comes back from the text editor (see the start of gridEditor). If nothing
        // changed there, the grid and its export stay as they were. The panel of the text editor
        // is hidden when the grid editor shows.
        editor.bind("show_again", function(){
            var hidden = grid_hidden(editor);
            // Compare the markup of the body first, because the same document gives the same
            // content. A read of the content serializes the document (approximately a third of a
            // second for each megabyte). TinyMCE's raw format is not sufficient: it removes a
            // selection attribute also from text that spells one.
            if(hidden && tinyEditor.getBody().innerHTML !== left_with_body){
                var content = tinyEditor.getContent();
                if(content !== left_with && !follow_text_editor(content)) return;
            }
            tinymce_panel.hide();
            editor.show();
            if(hidden) field_follows(tinyEditor, textarea);
            // Clear the state of the last switch to the text editor. The next switch sets it again.
            left_with = left_with_body = null;
        });

        // drag columns
        jQuery(".grid_editor_menu .drg_column", editor).draggable({
            connectToSortable: GRID_ROOT,
            cursor: 'move',          // sets the cursor apperance
            revert: 'invalid',       // makes the item to return if it isn't placed into droppable
            revertDuration: -1,     // duration while the item returns to its place
            opacity: 1,           // opacity while the element is dragged
            helper: "clone"
        });

        //draggable content elements
        jQuery(".grid_editor_menu .drg_item", editor).draggable({
            connectToSortable: "#"+editor_id+" .grid_sortable_items",
            cursor: 'move',          // sets the cursor apperance
            revert: 'invalid',       // makes the item to return if it isn't placed into droppable
            revertDuration: -1,     // duration while the item returns to its place
            opacity: 1,           // opacity while the element is dragged
            zIndex: 1,           // opacity while the element is dragged
            helper: "clone"
        });

        // Sort the parents
        grid_root(editor).sortable({
            tolerance: "pointer",
            cursor: "move",
            revert: false,
            delay: 150,
            dropOnEmpty: true,
            items: ".drg_column",
            connectWith: GRID_ROOT,
            placeholder: "placeholder",
            start: function (e, ui) {
                ui.helper.css({'width': '' , 'height': ''}).addClass('col-md-' + jQuery(ui.helper).attr('data-col'));
                ui.placeholder.attr('class', jQuery(ui.helper).attr("class")).gridEditorInertHtml(ui.helper.gridEditorMarkup()).fadeTo("fast", 0.4);
            },
            over: function (e, ui) {
                ui.placeholder.attr('class', jQuery(ui.helper).attr("class"));
                $(this).addClass("hover-grid");
            },
            out: function (e, ui) {
                $(this).removeClass("hover-grid");
            },
            stop: function (e, ui) {
                ui.item.css({left: "", opacity: "", right: "", bottom: "", top: "", position: ""}).removeAttr("data-original-title").removeAttr("aria-describedby");
                if(!has_menu(ui.item)) parse_content_column(ui.item)
                editor.trigger("auto_save");
            }
        });

        function grid_content_manager(item) {
            // Sort the children (content elements)
            jQuery(item).sortable({
                tolerance: "pointer",
                cursor: "move",
                revert: false,
                delay: 150,
                dropOnEmpty: true,
                items: ".drg_item",
                connectWith: "#"+editor_id+' .grid_sortable_items',
                placeholder: "placeholder",
                start: function (e, ui) {
                    ui.helper.css({'width': '' , 'height': ''}).addClass('col-md-12');
                    ui.placeholder.attr('class', jQuery(ui.helper).attr("class")).gridEditorInertHtml(ui.helper.gridEditorMarkup()).fadeTo("fast", 0.4);
                },
                over: function (e, ui) {
                    $(this).addClass("hover-grid");
                },
                out: function (e, ui) {
                    $(this).removeClass("hover-grid");
                },
                stop: function (e, ui) {
                    ui.item.removeClass('col-md-12').css({left: "", opacity: "", right: "", bottom: "", top: "", position: ""}).removeAttr("data-original-title").removeAttr("aria-describedby");
                    if(!has_menu(ui.item)) parse_content_content(ui.item)
                    editor.trigger("auto_save");
                }
            });
        }

        return textarea;
    }

    // init all required actions for grid editor availability
    function init_grid_editor(){
        // auto switch on grid editor detected
        // A field that already has its grid editor is left as it is: the author stays in the
        // editor that was visible (see grid_takes_text_editor).
        var auto_switch_editor = function(editor){
            if(built_grid_of(editor.targetElm).length) return;
            if($.fn.isGridEditorContent(field_value(editor.targetElm)))
                $(editor.targetElm).gridEditor(editor);
        }
        tinymce_global_settings["init"].push(auto_switch_editor);
        tinymce_global_settings["custom_toolbar"].push("grid_editor");

        // A text editor removes the scripts from its content, and the embed blocks of a grid
        // contain scripts. A grid lost them when it went through a text editor: the author left the
        // grid editor, or edited an Editor block in its form.
        // For this reason, the script element is added to the valid elements of each text editor.
        // The editor then keeps a script as it keeps other elements:
        // - In its document, the script has a type that a browser does not run.
        // - The editor returns the script under its own type, with its text unchanged.
        // This applies to all the content of each text editor on a page that loads the grid editor.
        // Core applies its rules when the content is saved.
        // The rule is added to the settings of the editor, before the editor reads them. The
        // settings object of the page is not changed. The rule is added only if the editor has no
        // rule for the script element:
        // - A rule of the page for the script element stays in effect, also a narrower rule. The
        //   editor uses the last rule that it gets for an element.
        // - A rule for all elements ("*[...]") does not count. With only that rule, the editor
        //   keeps a script but removes the attributes that the script loads with.
        var SCRIPTS = "script[*]";
        var keep_scripts = function(editor){
            var settings = editor.settings;
            if(new tinymce.html.Schema(settings).elements.script) return;
            var elements = settings.extended_valid_elements || "";
            settings.extended_valid_elements = (elements ? elements + "," : "") + SCRIPTS;
        }

        // A paste is different. Its markup can come from any page, and a pasted script stays in the
        // editor where the author does not see it. The paste filter of the editor removed scripts
        // by the list of valid elements, which now includes the script element. For this reason,
        // the scripts are removed here from all pasted or dropped markup. Markup that says it was
        // copied in the editor also loses its scripts, because any markup can say that.
        // - The markup is parsed with the parser and the schema of the editor, as the editor reads
        //   it later. A browser reads some markup differently and finds no script where the editor
        //   finds one: a script after a plaintext tag or an incomplete tag, in a comment that a
        //   noscript ends early for the editor, or in a template.
        // - The work is done at PastePreProcess. At PastePostProcess, the editor first parses the
        //   markup in its own document. There, the handler of an element that does not load runs on
        //   the admin page.
        // - The listener is added at PreInit, after the plugins of the editor add theirs. The
        //   filters of the paste plugin then run first. The filter that removes style attributes
        //   from tags can make a script tag from a tag that spelled none.
        // - A paste that spells no script at that time is not changed.
        var paste_without_scripts = function(editor){
            editor.on("PreInit", function(){
                editor.on("PastePreProcess", function(e){
                    if(!/<script/i.test(e.content)) return;
                    // parse with the settings of the editor, as its parser reads inserted content
                    var parser = new tinymce.html.DomParser(editor.settings, editor.schema);
                    var root = parser.parse(e.content, {forced_root_block: false, isRootContent: true});
                    // Remove the scripts, and the nodes that can hide a script from this filter:
                    // - A comment or a CDATA section. The editor reads it to its end. A browser can
                    //   end it at the first ">" ("<!--->", "<![CDATA[ >") and read the remainder as
                    //   markup.
                    // - A processing instruction. The editor writes "<?xml ?>" as "<?xml?>", and
                    //   its next read continues to the first "/>", one tag too far. Raw text after
                    //   it can then become a script.
                    // These three are not content. Collect the nodes first: remove() unlinks a
                    // node, and a walk that continues from an unlinked node stops there.
                    var removed = [];
                    for(var node = root.firstChild; node; node = node.walk()){
                        if(node.name === "script" || node.type === 4 || node.type === 7 || node.type === 8) removed.push(node);
                    }
                    for(var i = 0; i < removed.length; i++) removed[i].remove();
                    e.content = new tinymce.html.Serializer({validate: editor.settings.validate}, editor.schema).serialize(root);
                });
            });
        }

        // The editor puts each top-level node of its content that is not a block into a paragraph.
        // A top-level script then comes back in a paragraph that nobody wrote. The parser of the
        // editor already reads a script as a block, but the block element map of the editor does
        // not have it. The editor reads that map by two names:
        // - "SCRIPT", for an element of the editor's document. The code that adds the paragraph,
        //   and the lists plugin, test if the map has the name. (Before TinyMCE 4.7.4, the minimum
        //   for the gem, that code tests the value.) The block test of the editor, Indent and the
        //   search test the value. The search ignores the text of a script only while the script is
        //   not a block. For this reason, the name is in the map with the value false: no paragraph
        //   is added, and the search and Indent ignore the script.
        // - "script", for markup that goes into the editor. Here the script is a block, as it is
        //   for the parser. When inserted markup ends with a script that has a src, the caret stays
        //   before that script, not after it as bare text. (After a script with text, the editor
        //   stops at that text, and the caret stays after the markup.)
        // The two names are set at PreInit, before the editor gets its content.
        var script_takes_no_paragraph = function(editor){
            editor.on("PreInit", function(){
                var blocks = editor.schema.getBlockElements();
                blocks.SCRIPT = false;
                blocks.script = {};
            });
        }

        // Finds the end of a script as a browser does. TinyMCE ends a script at the first closing
        // tag, or at a tag that only starts like one ("</scriptx>"). A browser reads the text of a
        // script differently. "<!--" starts a comment, and "<script" in that comment starts a
        // second script. The next closing tag then ends the second script, not the element. An old
        // technique hides a script in a comment and writes a second script from it. TinyMCE cut
        // such a script at the tag that it writes and showed the remainder as text. The public
        // page, in a browser, read from the cut into the content after it.
        // TinyMCE gets the end of such an element from its schema: an object that it asks for the
        // next closing tag (the media plugin sets one for a video). The entry for the script now
        // uses the rules that the HTML standard gives for the text of a script.
        var script_end = {
            lastIndex: 0,
            exec: function(markup){
                var marks = /<!(?=--)|-->|<\/?script(?=[\t\n\f\r \/>])/gi, closing = /<\/script[^>]*>/gi;
                var TEXT = 0, COMMENT = 1, WRITTEN = 2, state = TEXT, mark;
                marks.lastIndex = this.lastIndex;
                while((mark = marks.exec(markup))){
                    var found = mark[0].toLowerCase();
                    if(found === "<!"){ if(state === TEXT) state = COMMENT; }
                    else if(found === "-->") state = TEXT;
                    else if(found === "<script"){ if(state === COMMENT) state = WRITTEN; }
                    else if(state === WRITTEN) state = COMMENT;
                    else {
                        closing.lastIndex = mark.index;
                        return closing.exec(markup);
                    }
                }
                return null;
            }
        };
        var script_ends_as_in_a_browser = function(editor){
            editor.on("PreInit", function(){ editor.schema.getSpecialElements().script = script_end; });
        }

        // Some hooks change the copy of the document that the editor makes for a read, and the content
        // that the read gives. PreProcess and PostProcess give them, but a read with no_events has no
        // such event. For this reason, read_step keeps the two steps of a hook for its editor, and
        // adds them to those events. steps_at_each_read makes the serializer of the editor run the
        // steps at a read with no_events: it gives them a copy of the document, as the editor makes it
        // for PreProcess, and then the content of the read.
        // A read in the tree format gives nodes, and a read with plain_read is a read of a hook
        // itself. Both get no step.
        var read_steps = new WeakMap();
        var read_step = function(editor, before, after){
            var steps = read_steps.get(editor) || {before: [], after: []};
            read_steps.set(editor, steps);
            if(before){
                steps.before.push(before);
                editor.on("PreProcess", function(e){ before(e.node); });
            }
            if(after){
                steps.after.push(after);
                editor.on("PostProcess", function(e){ if(typeof e.content === "string") e.content = after(e.content); });
            }
        };
        var steps_at_each_read = function(editor){
            editor.on("PreInit", function(){
                var serialize = editor.serializer.serialize;
                editor.serializer.serialize = function(node, args){
                    var steps = read_steps.get(editor);
                    if(!steps || !args || !args.no_events || args.plain_read || args.format === "tree" || !node || !node.ownerDocument)
                        return serialize.apply(this, arguments);
                    var copy = node.ownerDocument.implementation.createHTMLDocument("").body, root = copy;
                    if(node.nodeName === "BODY"){
                        for(var child = node.firstChild; child; child = child.nextSibling) copy.appendChild(copy.ownerDocument.importNode(child, true));
                    }
                    else root = copy.appendChild(copy.ownerDocument.importNode(node, true));
                    for(var b = 0; b < steps.before.length; b++) steps.before[b](root);
                    var content = serialize.call(this, root, args);
                    for(var a = 0; a < steps.after.length && typeof content === "string"; a++) content = steps.after[a](content);
                    return content;
                };
            });
        }

        // A plugin of the editor can mark text with its own elements (for example, a visible
        // no-break space). The editor removes them when its content is read, but in a script they
        // come back as part of the script text. For this reason, the elements in each script are
        // removed, and their text stays. PreProcess gets a copy that the editor makes for the read:
        // the marks stay in the editor, for the plugin to remove. The copy is queried directly: the
        // select() of the editor walks each element of the copy at each read, which takes some
        // milliseconds for a long post.
        var script_text_alone = function(editor){
            read_step(editor, function(node){
                if(node.nodeType !== 1) return;
                editor.dom.remove(node.querySelectorAll("script *"), true);
            });
        }

        // The protect setting of an editor is a list of patterns, for example [/<%[\s\S]*?%>/g].
        // Before the editor reads content, it writes each match as a comment: "<!--mce:protected "
        // and the match in the form that escape() gives. A read puts back a match only where the
        // parser of the editor finds a comment. In raw text and in an attribute value, the parser
        // finds no comment, and the match stays escaped. Raw text is the text of a script, a text
        // area or a similar element.
        // For this reason, filters of the serializer put back each match there, as it was written.
        var PROTECTED = /<!--mce:protected ([\w@*+\-.\/%]*)-->/g;
        // For each editor, the function that writes the tokens of protected_parts_kept in a text as
        // their matches.
        var value_tokens = new WeakMap();
        // protected_comments_kept writes each character of a comment that it keeps as a "%" code, also
        // each "-" of its "<!--". escape() keeps "-", so the part of a match never holds this code.
        var KEPT_COMMENT = "%2D";
        // A protected part can also hold text of a match, before, between or after its comments.
        // protected_comments_kept writes each character of that text as "%u" and four hex digits. A
        // character of a comment up to U+00FF has two hex digits, so "%u00" marks the text of a match.
        var KEPT_TEXT = /((?:%u00[0-9A-F]{2})+)/;
        // The end of a comment in the text after its "<!--", as a browser reads it. A browser ends
        // "<!-->" and "<!--->" at once.
        var COMMENT_END = /^-?>|--!?>/;
        // A browser writes the text of a text area or a title with "&lt;" and "&gt;", also the start
        // and the end of the comment.
        var PROTECTED_ENCODED = /&lt;!--mce:protected ([\w@*+\-.\/%]*)--&gt;/g;
        // In an svg, a title or a text area is not raw text. There a browser reads the comment as a
        // comment node and writes it as it is. Thus each form of the comment can be there.
        var PROTECTED_EITHER = new RegExp(PROTECTED.source + "|" + PROTECTED_ENCODED.source, "g");
        var protected_parts_kept = function(editor){
            if(!editor.settings.protect) return;
            var put_back = function(text, form, encode){
                return text.replace(form, function(comment, part, encoded_part){
                    if(part === undefined) part = encoded_part;
                    return encode ? encode(unescape(part)) : unescape(part);
                });
            };
            // The serializer writes each attribute value encoded, so a match there came back encoded: code
            // such as "<%= x %>" was no code any more, and a match with a ">" changed at each save. For
            // this reason, a read writes a token of letters in the place of each match in a value. After
            // the read, PostProcess writes each match as it was written in the place of its token. The
            // value gets the quotation mark that no match in it holds.
            // A read in the tree format gives nodes, and a read with plain_read is a read of a hook
            // itself. There the match goes back at once.
            var values = [], value_guard = "mcevalue" + Math.random().toString(36).slice(2).replace(/[^a-z]/g, "") + "v";
            var value_token = new RegExp(value_guard + "(\\d+)x", "g");
            var attributes_put_back = function(node, args){
                var later = args && !args.plain_read && args.format !== "tree";
                for(var i = 0; i < node.attributes.length; i++){
                    var attribute = node.attributes[i];
                    if(attribute.value.indexOf("<!--mce:protected ") === -1) continue;
                    node.attr(attribute.name, later ? attribute.value.replace(PROTECTED, function(comment, part){
                        return value_guard + (values.push(unescape(part)) - 1) + "x";
                    }) : put_back(attribute.value, PROTECTED));
                }
            };
            var values_as_written = function(text){
                return text.replace(value_token, function(token, number){ return values[number] === undefined ? token : values[number]; });
            };
            value_tokens.set(editor, values_as_written);
            // The serializer writes each value in double quotation marks, with each such mark in it
            // encoded. Thus the text from "=" and a mark to the next mark is one value.
            var value_with_tokens = new RegExp("=\"([^\"]*" + value_guard + "\\d+x[^\"]*)\"", "g");
            var values_put_back = function(content){
                return content.replace(value_with_tokens, function(found, value){
                    var pieces = value.split(new RegExp("(" + value_guard + "\\d+x)")), double = false, single = false;
                    for(var p = 1; p < pieces.length; p += 2){
                        pieces[p] = values_as_written(pieces[p]);
                        double = double || pieces[p].indexOf("\"") !== -1;
                        single = single || pieces[p].indexOf("'") !== -1;
                    }
                    if(!double || single) return "=\"" + pieces.join("") + "\"";
                    for(p = 0; p < pieces.length; p += 2) pieces[p] = pieces[p].replace(/'/g, "&#39;");
                    return "='" + pieces.join("") + "'";
                });
            };
            var encoded = function(text){ return tinymce.html.Entities.encodeRaw(text, true); };
            // The walk gives to found the root, if it is an element, and each element in it that
            // the selector finds. The content of a template element is not in the tree of the
            // document. For this reason, the walk also goes through the content of each template
            // that it finds.
            var each_element = function(root, selector, found){
                var roots = [root];
                var visit = function(element){
                    if(element.nodeName === "TEMPLATE" && element.content) roots.push(element.content);
                    found(element);
                };
                if(root.nodeType === 1) visit(root);
                for(var r = 0; r < roots.length; r++){
                    var elements = roots[r].querySelectorAll(selector);
                    for(var i = 0; i < elements.length; i++) visit(elements[i]);
                }
            };
            // With element_format xhtml, a filter of the serializer changes the text of a script or a
            // style. It removes a "<!--" at the start and a "-->" at the end of the text. Then it puts
            // the text in a CDATA section or in a comment. That filter runs before the filters of the
            // plugin, and it can remove the start or the end of a comment of the protect setting.
            // For this reason, before each read, guards go into the copy of the document for the
            // read. A guard goes before a comment at the start of the text, and before a "//" in
            // front of it. A guard also goes after a comment at the end. The filter for raw text then
            // removes each guard.
            // In an svg element, a browser reads the comment in a style or a script as a comment
            // node, not as text. For this reason, the guards go into the markup of the element.
            var guard = "mceprotected" + Math.random().toString(36).slice(2) + "x";
            var guarded_start = /^(\s*)(?=(?:\/\/)?\s*<!--mce:protected )/;
            var guarded_end = /(<!--mce:protected [\w@*+\-.\/%]*-->)(\s*)$/;
            var guards_added = function(root){
                if(editor.settings.element_format !== "xhtml" || !root || !root.querySelectorAll) return;
                each_element(root, "script, style, template", function(element){
                    if(!/^(script|style)$/i.test(element.nodeName)) return;
                    var markup = element.innerHTML;
                    var with_guards = markup.replace(guarded_start, "$1" + guard).replace(guarded_end, "$1" + guard + "$2");
                    if(with_guards !== markup) element.innerHTML = with_guards;
                });
            };
            // The filters for the text of the special elements. TinyMCE reads the content of a special
            // element as one text node. Each filter removes the guards first.
            var raw_text_names = Object.create(null);
            var texts_put_back = function(nodes, put){
                for(var i = 0; i < nodes.length; i++){
                    for(var child = nodes[i].firstChild; child; child = child.next){
                        if(child.type === 3) child.value = put(child.value.split(guard).join(""), nodes[i].name);
                    }
                }
            };
            // The editor gets this listener before it loads its plugins. Thus the listener runs before
            // the PreInit listeners of the plugins.
            editor.on("PreInit", function(){
                // When the editor gets content, a filter of its parser writes each style attribute
                // again. It splits each declaration at its first colon and lowercases a color value,
                // and thus breaks a match. The filter does not change a value that has a copy in
                // data-mce-style, and the serializer gives back that copy as it is. For this reason,
                // this callback goes first in the list of the style filter. It copies a value with a
                // match into data-mce-style as it was written. The list is internal to TinyMCE: in a
                // version without getAttributeFilters, the parser still writes the value again.
                // Limit: a change of the style in the editor, for example an alignment, writes the
                // value again from the reading of the browser. The browser ignores a declaration with
                // a match, so the match is lost.
                var parser_filters = editor.parser.getAttributeFilters ? editor.parser.getAttributeFilters() : [];
                for(var f = 0; f < parser_filters.length; f++){
                    if(parser_filters[f].name !== "style") continue;
                    parser_filters[f].callbacks.unshift(function(nodes){
                        for(var i = 0; i < nodes.length; i++){
                            var style = nodes[i].attr("style");
                            if(style && style.indexOf("<!--mce:protected ") !== -1 && !("data-mce-style" in nodes[i].attributes.map))
                                nodes[i].attr("data-mce-style", style);
                        }
                    });
                }
                var names = Object.keys(editor.schema.getSpecialElements());
                for(var n = 0; n < names.length; n++) raw_text_names[names[n]] = true;
                editor.serializer.addNodeFilter(names.join(","), function(nodes){
                    texts_put_back(nodes, function(text, name){
                        return put_back(text, name === "textarea" || name === "title" ? PROTECTED_EITHER : PROTECTED);
                    });
                });
                // The media plugin shows an iframe, a video, an audio or an object as a preview
                // element. Its filter for the data-mce-object attribute makes the element again from
                // the attributes of the preview. The data-mce-html attribute of the preview gives the
                // content: its markup, escaped. This filter runs first, because it is added first.
                //
                // With media_filter_html true, the media plugin writes that markup again with its
                // sanitizer, when it gets the content and at each read. The sanitizer encodes the
                // text and the attribute values. It removes some tags and attributes, also in a match,
                // but it keeps each comment as it is. In an attribute value, the comment has "&lt;"
                // and "&gt;". The match goes back encoded there, so that a quote cannot end the value.
                // In text, the match stays a comment with the guard in its name.
                //
                // After the read, the step of this hook puts back the match as it was written. A read in
                // the tree format or with plain_read gets no such step. There the match goes back now,
                // encoded while media_filter_html is true, else as it was written.
                //
                // A comment that protected_comments_kept keeps goes back as it was written, and the
                // sanitizer keeps its text. A protected part can also hold text of a match before,
                // between or after its comments. KEPT_TEXT finds that text, and it goes back encoded,
                // as each match there. Otherwise the sanitizer reads the markup of that text as markup.
                //
                // The sanitizer writes the end of each comment as "-->", also an end "--!>". It
                // removes the empty comment "<!---->". It reads no empty comment in "<!-->" or
                // "<!--->". It writes that text encoded, or as one comment up to the end of a later
                // comment.
                //
                // With media_filter_html false, the markup is the content as it was written. There
                // the comment in an attribute value has no "&lt;" and "&gt;", so the match goes back
                // as it was written, as in text.
                //
                // Limit: with media_filter_html true, the sanitizer also writes each style attribute
                // of that markup again, when it gets the content and at each read. A match that is a
                // whole declaration then comes back as the escaped comment. A match in a color value
                // comes back in lowercase.
                editor.serializer.addAttributeFilter("data-mce-object", function(nodes, name, args){
                    var later = !args.plain_read && args.format !== "tree";
                    var filter_on = editor.getParam("media_filter_html", true);
                    var in_text = function(comment, part){
                        if(later) return "<!--" + guard + part + "-->";
                        if(!filter_on) return unescape(part);
                        if(part.indexOf(KEPT_COMMENT) === -1) return encoded(unescape(part));
                        return part.split(KEPT_TEXT).map(function(codes, i){
                            return i % 2 ? encoded(unescape(codes)) : unescape(codes);
                        }).join("");
                    };
                    for(var i = 0; i < nodes.length; i++){
                        attributes_put_back(nodes[i], args);
                        // The live preview of an iframe holds the iframe. The media plugin takes the
                        // width and the height from that iframe.
                        if(nodes[i].firstChild && nodes[i].firstChild.type === 1) attributes_put_back(nodes[i].firstChild, args);
                        var html = nodes[i].attr("data-mce-html");
                        if(!html || html.indexOf("mce%3Aprotected") === -1) continue;
                        html = put_back(unescape(html).replace(PROTECTED, in_text), PROTECTED_ENCODED, encoded);
                        nodes[i].attr("data-mce-html", escape(html));
                    }
                });
            });
            // The serializer filters an attribute only by its name. After each write, the search finds
            // the names of the attributes that hold a match. It adds a filter for each name that it did
            // not find before. A match comes into the editor only through a write: the protect setting
            // makes its comment at BeforeSetContent, and each write then gives SetContent. Thus a read
            // gets no search of its own, also a read with no_events.
            // The parser of the editor writes each attribute name in lowercase. A browser keeps the
            // letter case of some names, for example viewBox of an svg element. Thus the search adds
            // the filter for the name in lowercase.
            // The media plugin gives the style of a media element to its preview element. The style
            // filter of the parser does not see that style, so the preview has no data-mce-style.
            // Then the serializer writes the style again at a read, and breaks a match. For this
            // reason, the search also copies such a style into data-mce-style as it was written. A write
            // in the raw format does not go through the parser, so the search copies such a style of
            // each element. It skips an element in the content of a special element: the serializer
            // reads that content as text and keeps each attribute there.
            // The search walks the body only when the content of the write holds a match. Each
            // SetContent gives that content as a string. There a comment in an attribute value can
            // have "&lt;" and "&gt;", and data-mce-html holds the comment escaped. The test finds
            // each form.
            var filtered = Object.create(null);
            var part_written = /mce(?::|%3A)protected/;
            var attribute_filter = function(nodes, name, args){
                for(var i = 0; i < nodes.length; i++) attributes_put_back(nodes[i], args);
            };
            var in_raw_text = function(element){
                var special = editor.schema.getSpecialElements();
                for(var parent = element.parentNode; parent && parent.nodeType === 1; parent = parent.parentNode){
                    if(special[parent.nodeName.toLowerCase()]) return true;
                }
                return false;
            };
            var names_filtered = function(root){
                each_element(root, "*", function(element){
                    var style = element.getAttribute("style");
                    if(style && style.indexOf("<!--mce:protected ") !== -1 && !element.hasAttribute("data-mce-style") &&
                       !in_raw_text(element))
                        element.setAttribute("data-mce-style", style);
                    for(var a = 0; a < element.attributes.length; a++){
                        var attribute = element.attributes[a], name = attribute.name.toLowerCase();
                        if(filtered[name] || attribute.value.indexOf("<!--mce:protected ") === -1) continue;
                        filtered[name] = true;
                        editor.serializer.addAttributeFilter(name, attribute_filter);
                    }
                });
            };
            // A plugin can add a special element at its PreInit, after the filter above. The media
            // plugin adds video, audio and object. A browser reads their content as markup, so the
            // comment of a match in text is a comment there. In an attribute value and in the text of
            // a text area or a title, the comment has "&lt;" and "&gt;". Such content stays in the
            // document only where the media plugin shows no preview, for example in a
            // data-ephox-embed-iri element. After each write with a match, the search adds a filter
            // for each special element that has none. It puts back a match in an attribute value
            // encoded, and each other match as written.
            // A browser writes a quote in an attribute value as "&quot;". Thus a tag ends at the first
            // ">" after its quoted values.
            var in_markup = new RegExp('<[a-zA-Z][^>"]*(?:"[^"]*"[^>"]*)*>|' + PROTECTED_EITHER.source, "g");
            var markup_filter = function(nodes){
                texts_put_back(nodes, function(text){
                    return text.replace(in_markup, function(found, part, encoded_part){
                        if(part === undefined && encoded_part === undefined)
                            return put_back(put_back(found, PROTECTED), PROTECTED_ENCODED, encoded);
                        return unescape(part === undefined ? encoded_part : part);
                    });
                });
            };
            var special_names_filtered = function(){
                var names = Object.keys(editor.schema.getSpecialElements());
                for(var n = 0; n < names.length; n++){
                    if(raw_text_names[names[n]]) continue;
                    raw_text_names[names[n]] = true;
                    editor.serializer.addNodeFilter(names[n], markup_filter);
                }
            };
            // SettleSetContent gives the document of a round of protected_comments_kept.
            var filters_added = function(e, body){
                if(typeof e.content === "string" && !part_written.test(e.content)) return;
                special_names_filtered();
                names_filtered(body);
            };
            editor.on("SetContent", function(e){ filters_added(e, editor.getBody()); });
            editor.on("SettleSetContent", function(e){ filters_added(e, e.body); });
            // The filter for data-mce-object leaves each match in the text of media content as a
            // comment with the guard in its name. Only that filter writes such a comment.
            var media_part = new RegExp("<!--" + guard + "([\\w@*+\\-.\\/%]*)-->", "g");
            read_step(editor, guards_added, function(content){
                if(content.indexOf(guard) !== -1) content = put_back(content, media_part);
                if(values.length) content = values_as_written(values_put_back(content));
                values = [];
                return content;
            });
        }

        // A marker takes the place of a match of the protect setting in a copy of the content. It has
        // letters: the prefix, the number of the match in letters, and "z". With as_text, a "0" can
        // come before them. Thus a marker cannot end a comment or a tag. The prefix has random
        // letters, so that the content cannot spell it.
        //
        // A browser reads a "<" and a letter as the start of a tag. It reads a "<" before a part that
        // starts with no letter as text. Thus with as_text, the marker of such a part starts with "0".
        // A part that starts with "!", "/" or "?" keeps the letters: a "<" before it starts markup
        // that ends at a ">".
        //
        // The letters of a marker must not change a match of a later pattern, and a later pattern
        // must not match in an earlier match. For this reason, the search of each pattern reads a
        // text with one character, EARLIER, in the place of each earlier match. Then it finds the
        // place of each match in the copy.
        //
        // A pattern can read that character as any other character. Thus "[^>]*" goes through an
        // earlier match, and "\w" does not. A match that holds an earlier match holds its marker.
        // A lookahead cannot read the text of an earlier match. A match that is only that
        // character does not count.
        var EARLIER = String.fromCharCode(0xFFFC);
        // The first character of a probe of text for DOMParser. It is a part of no markup, so the read of
        // the text around the probe does not change.
        var TEXT_PROBE = String.fromCharCode(0xE000);
        // The probes of a text at which a browser reads markup, or null when no probe can say that.
        // Each probe is TEXT_PROBE and a sentinel, and DOMParser reads the text. A browser reads markup
        // at a probe that is text of an element with no raw text. In a CDATA section, the text after
        // the probe starts with a "<" and the start of a name, and a browser reads no markup there.
        // Text nodes that follow each other count as one text, because a browser can split a long
        // text. A browser drops text in content with a frameset, and in a template after a col
        // element: the function then gives null.
        var RAW_TEXT_ELEMENT = /^(?:script|style|textarea|title|xmp|iframe|noembed|noframes|plaintext)$/i;
        var probes_in_markup = function(probed, found){
            if(/<frameset/i.test(probed) || (/<template/i.test(probed) && /<col/i.test(probed))) return null;
            var reads = Object.create(null);
            var walk = function(node, element){
                for(var child = node.firstChild, data = ""; child; child = child.nextSibling){
                    if(child.nodeType === 3 && element){
                        data += child.data;
                        if(child.nextSibling && child.nextSibling.nodeType === 3) continue;
                        var raw = element.namespaceURI === "http://www.w3.org/1999/xhtml" && RAW_TEXT_ELEMENT.test(element.nodeName);
                        if(!raw && data.indexOf(TEXT_PROBE) !== -1) data.replace(found, function(sentinel, letters, from){
                            if(!/^<[!?\/a-z]/i.test(data.substr(from + sentinel.length, 2))) reads[sentinel] = true;
                            return sentinel;
                        });
                        data = "";
                    }
                    if(child.nodeName === "TEMPLATE" && child.content) walk(child.content, child);
                    walk(child, child);
                }
            };
            walk(new DOMParser().parseFromString(probed, "text/html"), null);
            return reads;
        };
        var match_markers = function(name, as_text){
            var letters = "mce" + name + Math.random().toString(36).slice(2).replace(/[^a-z]/g, "");
            var prefix = letters + "q", text_prefix = "0" + letters + "w";
            var found = new RegExp((as_text ? "(?:" + prefix + "|" + text_prefix + ")" : prefix) + "([a-j]+)z", "g");
            var at_start = new RegExp("^" + found.source);
            var markers = {
                found: found,
                // The marker that starts the text, or null.
                at_start: function(text){
                    var marker = at_start.exec(text);
                    return marker && marker[0];
                },
                // Writes each marker back as its part, or as the result of write for its part and the marker.
                as_written: function(text, parts, write){
                    return text.replace(found, function(marker, letters){
                        var part = parts[Number(letters.replace(/[a-j]/g, function(letter){ return "abcdefghij".indexOf(letter); }))];
                        return write ? write(part, marker) : part;
                    });
                },
                // Adds the part to parts, and gives its marker.
                marker_for: function(parts, part){
                    var number = String(parts.push(part) - 1).replace(/\d/g, function(digit){ return "abcdefghij".charAt(digit); });
                    return (as_text && !/^[a-zA-Z!\/?]/.test(part) ? text_prefix : prefix) + number + "z";
                },
                // Writes each match as a marker, and adds the match to parts. The markers of others, a
                // list of other markers in the content, count as the markers of this list.
                //
                // The search finds the matches as replace() finds them. A pattern without the "g" flag,
                // or a string, gives its first match only, unless every is true. A match in the
                // protected part of a comment that protected_comments_kept keeps does not count,
                // because that part is hidden. A match that starts the comment is also in that part.
                // Thus the first match can be a match after that comment.
                marked: function(content, patterns, parts, others, every){
                    var lists = [markers].concat(others || []);
                    tinymce.each(patterns, function(pattern){
                        // The markers of the content in their order. Each span gives the start and the
                        // end of a marker in the content. Then it gives the start and the end of the
                        // place of that marker in all, the text of the search. The last item is the
                        // text in that place: EARLIER, or no text for an empty match of this list.
                        var spans = [], all = "", from = 0;
                        tinymce.each(lists, function(list){
                            content.replace(list.found, function(marker, letters, at){
                                var empty = list === markers && markers.as_written(marker, parts) === "";
                                spans.push([at, at + marker.length, 0, 0, empty ? "" : EARLIER]);
                                return marker;
                            });
                        });
                        spans.sort(function(a, b){ return a[0] - b[0]; });
                        tinymce.each(spans, function(span){
                            all += content.slice(from, span[0]);
                            span[2] = all.length;
                            all += span[4];
                            span[3] = all.length;
                            from = span[1];
                        });
                        all += content.slice(from);
                        // A copy of the pattern with the "g" flag, so that the search can start at each character.
                        var regex = Object.prototype.toString.call(pattern) === "[object RegExp]";
                        var search = regex ?
                            new RegExp(pattern.source, pattern.flags.indexOf("g") === -1 ? pattern.flags + "g" : pattern.flags) :
                            new RegExp(String(pattern).replace(/[\\^$.*+?()[\]{}|]/g, "\\$&"), "g");
                        var first_only = !every && (!regex || !pattern.global), written = "", last = 0, match;
                        // True when the match from start to end is only the place of an earlier match.
                        var is_earlier = function(start, end){
                            for(var s = 0; s < spans.length; s++){
                                if(start === spans[s][2] && end === spans[s][3]) return true;
                            }
                            return false;
                        };
                        // The place in the content of a place in all. A start is after each earlier
                        // match that ends before it or at it. An end is before each earlier match that
                        // starts after it or at it.
                        var in_content = function(place, is_end){
                            var at = place;
                            for(var s = 0; s < spans.length; s++){
                                if(is_end ? spans[s][2] < place : spans[s][3] <= place) at += spans[s][1] - spans[s][0] - (spans[s][3] - spans[s][2]);
                            }
                            return at;
                        };
                        // After an empty match, or a match that does not count, the search goes on at the
                        // next character. With the "u" or the "v" flag, a character can be two code units.
                        // A search from the second unit starts again at the first, and finds the same match.
                        var two_units = regex && /[uv]/.test(search.flags);
                        var next = function(at){
                            var code = all.charCodeAt(at);
                            return two_units && code >= 0xD800 && code <= 0xDBFF && (all.charCodeAt(at + 1) & 0xFC00) === 0xDC00 ? at + 2 : at + 1;
                        };
                        while((match = search.exec(all))){
                            var start = match.index, end = start + match[0].length, skipped = is_earlier(start, end);
                            if(end === start || skipped) search.lastIndex = next(start);
                            if(skipped) continue;
                            var first = in_content(start), after = in_content(end, true);
                            written += content.slice(last, first) + markers.marker_for(parts, markers.as_written(content.slice(first, after), parts));
                            last = after;
                            if(first_only) break;
                        }
                        content = written + content.slice(last);
                    });
                    return content;
                }
            };
            return markers;
        };

        // A match can start with the end of a tag, ">" or "/>", or end with the start of a tag, "<" or
        // "</". A comment of the protect setting in that place breaks the tag: the editor reads the
        // rest of the tag as text. For this reason, those characters stay in the copy as they are,
        // and only the rest of the match keeps a marker.
        //
        // A match can also end with the "<" and the first characters of the name. It can also
        // start in a tag that starts before it, and hold the ">" of that tag. Then the part of the
        // match in the tag stays in the copy. Such a match starts in the name, or the parser reads
        // its comment in the tag, outside a quoted value. A match that holds a "<" and more than a
        // name is code for the editor, and stays one marker.
        //
        // The same applies to a processing instruction. A match can end with its start, "<?" or
        // "<" before the "?". It can start with its end, "?>" or ">" after the "?". It can also end
        // with that "?>", or with the "?" before the ">".
        //
        // The parser of the editor reads the copy to find those places. There each marker is a
        // comment of the protect setting, because the editor gets a comment in that place. The
        // shown callback writes the other markers of the copy as the editor gets them. A sentinel of
        // letters goes after each ">" or "/>" that starts a match, and before each "<" or "</" that
        // ends a match. A sentinel also goes after the ">" of a "?>" that the match ends with or
        // ends before.
        //
        // The parser gives the text between two tags. A text that starts with a sentinel shows the
        // end of a tag or of a processing instruction before it. A comment, a CDATA section or a
        // doctype can also end there. The parser gives each of those to a callback, so the text
        // counts only when the callback before it is not one of those. The parser runs without
        // validation, so that each start tag also goes to a callback. At the end of a match, a
        // "?>" counts only after the callback of a processing instruction.
        //
        // A text that ends with a sentinel shows the start of a tag or of a processing instruction
        // after it, when a name follows. The parser reads a tag that nothing closes as text, up to
        // the end of the content.
        // Then that text comes next, and the place does not count. The ">" of a comment can also
        // end that tag, outside a quoted value. The parser then gives a part of the comment as an
        // attribute name, with the marker in it. Such a tag is broken, and the place does not count.
        //
        // A ">" that ends no tag can end a comment, and thus change the reading after it. For this
        // reason, the parser reads the copy again with only the places that counted, until each
        // place counts.
        var tag_ends_given_back = function(editor, markers, sentinels, copy, parts, shown, given){
            var places = [], inner = [], by_marker = Object.create(null);
            copy.replace(markers.found, function(marker, letters, at){
                var part = markers.as_written(marker, parts), lead = /^[\/?]?>/.exec(part), rest = lead ? part.slice(lead[0].length) : part;
                var tail = /<[\/?]?(?:[A-Za-z][A-Za-z0-9\-_:.]*)?$/.exec(rest), close = tail ? null : /\?>?$/.exec(rest);
                if(close && close[0] === "?" && copy.charAt(at + marker.length) !== ">") close = null;
                var place = {marker: marker, at: at, part: part, lead: lead ? lead[0] : "", tail: tail ? tail[0] : "", close: close ? close[0] : ""};
                if(lead || tail || close) places.push(place);
                // The match can start in a tag only when a "<" comes after the last ">" before it.
                if(!lead && part.indexOf(">") !== -1 && copy.lastIndexOf("<", at) > copy.lastIndexOf(">", at)) inner.push(place);
                return marker;
            });
            if(!places.length && !inner.length) return copy;
            // The editor drops a tag of an element that its schema does not hold, and the "<" of the match
            // goes with that tag. Thus the start of a tag counts only for an element of that schema. The
            // name of the element is the name in the match and the name characters after the match.
            places = tinymce.grep(places, function(place){
                var named = /^<\/?([A-Za-z][A-Za-z0-9\-_:.]*)?$/.exec(place.tail);
                var name = named ? (named[1] || "") + /^[A-Za-z0-9\-_:.]*/.exec(copy.substr(place.at + place.marker.length, 64))[0] : "";
                if(/^[A-Za-z]/.test(name) && !editor.schema.getElementRule(name.toLowerCase())) place.tail = "";
                return place.lead || place.tail || place.close;
            });
            if(!places.length && !inner.length) return copy;
            // The parser of the editor reads no tag whose "<" a match holds. Thus it can read a tag in the
            // attributes of that tag, where a browser reads none. For this reason, the start of a tag at
            // the end of a match counts only where a browser reads text. DOMParser reads the content as
            // it was written, with a probe of text before each such start. A probe in no Text node is in
            // a tag, in an attribute value or in a comment, and its place does not count.
            //
            // A browser can split a long text into more than one Text node, so the search reads the Text
            // nodes that follow each other as one text. A browser drops text in content with a frameset,
            // and in a template after a col element. Such content gets no probe.
            var probes = [], tails = Object.create(null);
            tinymce.each(places, function(place){
                if(!place.tail) return;
                place.probe = sentinels.marker_for(probes, "");
                tails[place.marker] = place;
            });
            var probed = !probes.length ? "" : shown(copy.replace(markers.found, function(marker){
                var place = tails[marker];
                if(!place) return markers.as_written(marker, parts);
                return place.part.slice(0, place.part.length - place.tail.length) + TEXT_PROBE + place.probe + place.tail;
            }));
            if(probes.length && !/<frameset/i.test(probed) && !(/<template/i.test(probed) && /<col/i.test(probed))){
                var in_text = Object.create(null);
                var read_probes = function(node){
                    for(var child = node.firstChild, data = ""; child; child = child.nextSibling){
                        if(child.nodeType === 3){
                            data += child.data;
                            if(child.nextSibling && child.nextSibling.nodeType === 3) continue;
                            if(data.indexOf(TEXT_PROBE) !== -1) data.replace(sentinels.found, function(probe){ in_text[probe] = true; return probe; });
                            data = "";
                        }
                        if(child.nodeName === "TEMPLATE" && child.content) read_probes(child.content);
                        read_probes(child);
                    }
                };
                read_probes(new DOMParser().parseFromString(probed, "text/html"));
                places = tinymce.grep(places, function(place){
                    if(place.tail && !in_text[place.probe]) place.tail = "";
                    return place.lead || place.tail || place.close;
                });
                if(!places.length && !inner.length) return copy;
            }
            var rest_of = function(place){
                return place.part.slice(place.lead.length, place.part.length - place.tail.length - place.close.length);
            };
            var atom = function(marker){ return "<!--mce:protected " + marker + "-->"; };
            var at_end = new RegExp("(?:" + sentinels.found.source + ")$"), in_name = new RegExp(markers.found.source);
            var before_end = new RegExp("(" + sentinels.found.source + ")>", "g");
            // The markers that the parser reads in an attribute name.
            var in_tag = Object.create(null);
            // The parser reads the copy until each place counts.
            var settled = function(){
                for(var all = false; !all;){
                    var list = [], ends = Object.create(null), starts = Object.create(null), closes = Object.create(null);
                    var moved = Object.create(null), counted = Object.create(null);
                    by_marker = Object.create(null);
                    in_tag = Object.create(null);
                    tinymce.each(places, function(place){ by_marker[place.marker] = place; });
                    var text = shown(copy.replace(markers.found, function(marker){
                        var place = by_marker[marker];
                        if(!place) return atom(marker);
                        place.after = place.lead && sentinels.marker_for(list, "");
                        place.before = place.tail && sentinels.marker_for(list, "");
                        place.closed = place.close && sentinels.marker_for(list, "");
                        if(place.after) ends[place.after] = true;
                        if(place.before) starts[place.before] = true;
                        if(place.closed) closes[place.closed] = true;
                        if(place.close === "?") moved[place.closed] = true;
                        return place.lead + place.after + (rest_of(place) && atom(marker)) + place.before + place.tail + place.close + place.closed;
                    }).replace(before_end, function(found, sentinel){ return moved[sentinel] ? ">" + sentinel : found; }));
                    var kind = "", open = null, open_end = false;
                    // The parser gives no callback for an end tag that no open element has, and the editor drops
                    // that tag. Thus the start of an end tag counts only when the callback of an end tag comes
                    // next.
                    var no_end_tag = function(){ if(open && open_end) delete counted[open]; };
                    var token = function(name){
                        return function(){
                            if(name !== "end") no_end_tag();
                            kind = name;
                            open = null;
                        };
                    };
                    new tinymce.html.SaxParser({
                        validate: false,
                        start: function(name, attributes){
                            no_end_tag();
                            for(var a = 0; a < attributes.length; a++){
                                var named = in_name.exec(attributes[a].name), value = attributes[a].value || "";
                                // A protect comment of the content can end the tag in the same way. The parser then
                                // gives the start of that comment as an attribute name, or the comment after an open
                                // quotation mark as a value.
                                if(open && !named && (/--mce:protected$/.test(attributes[a].name) || /^["'][^"']*<!--mce:protected/.test(value))) delete counted[open];
                                if(!named) continue;
                                in_tag[named[0]] = true;
                                if(open) delete counted[open];
                            }
                            kind = "start";
                            open = null;
                        },
                        end: token("end"),
                        comment: token("comment"),
                        cdata: token("cdata"),
                        doctype: token("doctype"),
                        pi: token("pi"),
                        text: function(value){
                            no_end_tag();
                            if(open && value === tinymce.html.Entities.decode(text.slice(text.indexOf(open) + open.length))) delete counted[open];
                            open = null;
                            var first = sentinels.at_start(value), last = at_end.exec(value);
                            if(first && ends[first] && !/^(?:comment|cdata|doctype)$/.test(kind)) counted[first] = true;
                            if(first && closes[first] && kind === "pi") counted[first] = true;
                            var after_last = last && starts[last[0]] ? text.slice(text.indexOf(last[0]) + last[0].length) : "";
                            if(/^<(?:\/?[A-Za-z]|\?[^\s\/<>])/.test(after_last)){
                                counted[last[0]] = true;
                                open = last[0];
                                open_end = after_last.charAt(1) === "/";
                            }
                            kind = "text";
                        }
                    }, editor.schema).parse(text);
                    no_end_tag();
                    all = true;
                    places = tinymce.grep(places, function(place){
                        if(place.lead && !counted[place.after]){
                            place.lead = "";
                            all = false;
                        }
                        if(place.tail && !counted[place.before]){
                            place.tail = "";
                            all = false;
                        }
                        if(place.close && !counted[place.closed]){
                            place.close = "";
                            all = false;
                        }
                        return place.lead || place.tail || place.close;
                    });
                }
            };
            settled();
            // The end in the part of a start tag that starts before the part, or 0. The parser reads
            // the copy with the part as text. One sentinel goes before the part, and one after each
            // ">" of the part. The tag counts when its callback gives the first sentinel in the name
            // or in an attribute. The text after it must also start with a sentinel of a ">".
            var tag_end_in = function(place){
                var list = [], start = sentinels.marker_for(list, ""), lengths = Object.create(null), length = 0, holds = false;
                var until = place.part.length - place.tail.length - place.close.length;
                var as_text = start + place.part.slice(0, until).replace(/>/g, function(found, at){
                    var after = sentinels.marker_for(list, "");
                    lengths[after] = at + 1;
                    return found + after;
                }) + place.part.slice(until);
                var has = function(text){ return (text || "").indexOf(start) !== -1; };
                var other = function(){ holds = false; };
                new tinymce.html.SaxParser({
                    validate: false,
                    start: function(name, attributes){
                        holds = has(name);
                        for(var a = 0; a < attributes.length; a++) holds = holds || has(attributes[a].name) || has(attributes[a].value);
                    },
                    end: other,
                    comment: other,
                    cdata: other,
                    doctype: other,
                    pi: other,
                    text: function(value){
                        var first = sentinels.at_start(value);
                        if(!length && holds && first && lengths[first]) length = lengths[first];
                        holds = false;
                    }
                }, editor.schema).parse(shown(copy.replace(markers.found, function(marker){
                    var set = by_marker[marker];
                    if(marker === place.marker) return as_text;
                    return set ? set.lead + (rest_of(set) && atom(marker)) + set.tail + set.close : atom(marker);
                })));
                return length;
            };
            // The parser reads an end tag only as "</", a name and ">". It gives the name of the open
            // element to the callback, and no callback for a name that no open element has. Thus
            // tag_end_in finds no end tag. The text before the part and the part give that tag, and
            // settled then tests that a tag ends there.
            // Whether the text of a tag ends in a quoted attribute value.
            var in_open_value = function(text){
                for(var at = 0, quote = ""; at < text.length; at++){
                    var character = text.charAt(at);
                    if(quote) quote = character === quote ? "" : quote;
                    else if((character === "\"" || character === "'") && /=[\t\n\f\r ]*$/.test(text.slice(0, at))) quote = character;
                }
                return quote !== "";
            };
            var more = false;
            tinymce.each(inner, function(place){
                var named = /<\/?(?:[A-Za-z][A-Za-z0-9\-_:.]*)?$/.exec(copy.slice(0, copy.indexOf(place.marker)));
                var end_tag = named && /^<\/[A-Za-z][A-Za-z0-9\-_:.]*>/.exec(named[0] + place.part), length = 0;
                if(place.lead) return;
                if(end_tag) length = end_tag[0].length - named[0].length;
                else if(in_tag[place.marker] || named) length = tag_end_in(place);
                if(!length || length > place.part.length - place.tail.length - place.close.length) return;
                place.lead = place.part.slice(0, length);
                // The match can start a new token of the tag: white space, a "/", a "=" or a quote comes
                // before it, outside a quoted value. Its part in the tag is then code, for example "<%= x %>": the
                // editor would read it as attributes of the tag, and drop them. A part with a "<" is code
                // too, also right after a name.
                var before = copy.slice(copy.lastIndexOf("<", place.at), place.at);
                place.code = !end_tag && !in_open_value(before) && (/[\t\n\f\r \/="']$/.test(before) || place.lead.indexOf("<") !== -1);
                if(places.indexOf(place) === -1) places.push(place);
                more = true;
            });
            if(more) settled();
            by_marker = Object.create(null);
            tinymce.each(places, function(place){ by_marker[place.marker] = place; });
            // given takes the marker of each match whose end gave back the start of a start tag.
            return copy.replace(markers.found, function(marker, letters, at){
                var place = by_marker[marker];
                if(!place) return marker;
                var rest = rest_of(place) && markers.marker_for(parts, rest_of(place));
                if(given && rest && place.tail && /^<[A-Za-z]/.test(place.tail + copy.substr(at + marker.length, 1))) given[rest] = true;
                // given takes the marker of an empty part after the code of a match in a tag, with the length
                // of the code and the marker of the rest of the match.
                var code = "";
                if(given && place.lead && place.code){
                    code = markers.marker_for(parts, "");
                    given[code] = {code: place.lead.length, rest: rest};
                }
                return place.lead + code + rest + place.tail + place.close;
            });
        };

        // Gives the function that writes a hidden comment of the copy as its match. hidden gives the
        // markers of the comments of the protect setting in the copy. matches_protected_once and
        // protected_comments_kept use that function.
        //
        // Only a raw write, for example an undo, gives the markup of the editor, where such a comment
        // holds a match. At another write, is_raw is false. The content then holds that comment as
        // text that somebody wrote, and the function gives it back as it is. A protected part of
        // protected_comments_kept is no such text: that listener wrote it at a write of this task.
        // kept lists those parts, and the function writes each of them as its match at each write.
        var hidden_matches = function(editor, hidden, copy, is_raw, kept){
            var places = null;
            // The hidden markers in an attribute value and in the text of a text area or a title, as the
            // parser of the editor reads the copy. A browser writes a "<" and a ">" there as "&lt;" and
            // "&gt;". The matches are not markers in this copy, so a match that holds a tag can change
            // that reading.
            var encoded_places = function(){
                var found = Object.create(null), name = null;
                var mark = function(text){ text.replace(hidden.found, function(marker){ found[marker] = true; return marker; }); };
                new tinymce.html.SaxParser({
                    validate: editor.settings.validate,
                    start: function(element, attributes){
                        name = element;
                        for(var a = 0; a < attributes.length; a++) mark(attributes[a].value);
                    },
                    text: function(text, raw){
                        if(raw && (name === "textarea" || name === "title")) mark(text);
                    }
                }, editor.schema).parse(copy);
                return found;
            };
            // The match of a hidden comment. The form with "&lt;" and "&gt;" is a comment of the
            // protect setting only in an attribute value and in the text of a text area or a title.
            // Elsewhere it is text of the content, and stays as it is.
            return function(comment, marker){
                if(!is_raw && (!kept || kept.indexOf(comment) === -1)) return comment;
                var form = PROTECTED;
                if(comment.indexOf("&lt;") === 0){
                    places = places || encoded_places();
                    if(!places[marker]) return comment;
                    form = PROTECTED_ENCODED;
                }
                return comment.replace(form, function(found, part){ return unescape(part); });
            };
        };

        // TinyMCE runs each pattern of the protect setting over the whole content. A pattern can then
        // match in the comment that an earlier pattern wrote, and the read gives back the match broken.
        // An undo writes the markup of the editor again, with the comments, and the patterns run again.
        // For this reason, the listener writes the comments in place of TinyMCE. It hides each comment
        // of the protect setting, and writes each match as a marker, one pattern after the other. Then
        // it writes each marker as the comment that TinyMCE writes.
        //
        // At an undo, a match of a later pattern can hold a whole hidden comment, for example when the
        // editor changed the markup around it. Its part then gets the match of that comment, not the
        // comment. Otherwise the read gives back the comment, and the match is lost. At a write that
        // is not raw, such a comment in a match is text of the match, and stays as it is.
        //
        // Before the listener writes the comments, tag_ends_given_back takes the start or the end
        // of a tag out of each match. Then instructions_kept writes each processing instruction
        // with a match as one part.
        //
        // TinyMCE reads the setting after PostRender and adds its listener. At PostRender, the setting
        // becomes an empty list, and the listener goes where TinyMCE adds its listener. When the
        // editor is removed, the setting gets the patterns back. Core can make a new editor from the
        // settings of a removed editor, for example at the drop of a custom field.
        //
        // PROTECTED_COMMENT finds the comment in each form that the markup of the editor has. Each form
        // has its own end: the part of a comment holds a "-->" of its match as "--%3E".
        //
        // Limit: the fullpage plugin reads the empty list, and writes no match as a comment before it
        // splits the page. A match that holds "<body" or "</body" can then split it at the wrong place.
        var PROTECTED_COMMENT = new RegExp([
            "<!--mce:protected [\\w@*+\\-.\\/%]*?-->",
            "&lt;!--mce:protected [\\w@*+\\-.\\/%]*?--&gt;",
            "%3C%21--mce%3Aprotected%20[\\w@*+\\-.\\/%]*?--%3E",
            "%26lt%3B%21--mce%3Aprotected%20[\\w@*+\\-.\\/%]*?--%26gt%3B"
        ].join("|"), "g");
        var matches_protected_once = function(editor){
            var patterns = editor.settings.protect;
            if(!patterns) return;
            var hidden = match_markers("protectedhidden"), markers = match_markers("protectedmatch");
            var sentinels = match_markers("protectedtagend");
            // The editor reads the text from "<?" and a name to the next "?>" or "/>" as a processing
            // instruction. It writes that text encoded, also at each read. A comment of the protect
            // setting there then comes back escaped. For this reason, a processing instruction that
            // holds a match or a hidden comment becomes one part, with its "<?" and its end.
            //
            // The editor reads a CDATA section from "<![CDATA[" to the next "]]>", and removes each
            // "<!--" and "-->" from its text. A comment of the protect setting there then comes back
            // as text. For this reason, a CDATA section that holds a match or a hidden comment becomes
            // one part too. cdata_text gives a text as the parser gives the text of a CDATA section.
            //
            // The parser of the editor reads the marked copy to find each processing instruction.
            // There each marker is a comment of the protect setting with the marker as its text,
            // because the editor gets a comment in that place. A hidden comment in another form is
            // text there, and stays as it is.
            //
            // The parser gives the name and the text, but no position. The first marker of the text
            // gives the place in the marked copy. The start is a "<?" and the name before that
            // marker, and the end is a ">" after it. The search takes the first start and end that
            // give the same name and text. The parser also ends a processing instruction at a "?"
            // or a "/" that ends the content. Thus the end of the copy is the last end of the search.
            var INSTRUCTION = /^<\?([^\s\/<>]+) ?([\w\W]*?)[?\/]>$/;
            var either = new RegExp(markers.found.source + "|" + hidden.found.source);
            var cdata_text = function(text){
                while(/<!--|--!?>/.test(text)) text = text.replace(/<!--|--!?>/g, "");
                return text;
            };
            var instructions_kept = function(marked, parts, comments){
                if((marked.indexOf("<?") === -1 && marked.indexOf("<![CDATA[") === -1) || !either.test(marked)) return marked;
                var as_comments = function(text){
                    return hidden.as_written(text.replace(markers.found, "<!--mce:protected $&-->"), comments, function(comment, marker){
                        return comment.indexOf("<!--") === 0 ? "<!--mce:protected " + marker + "-->" : comment;
                    });
                };
                var spans = [];
                new tinymce.html.SaxParser({
                    validate: false,
                    cdata: function(text){
                        var marker = either.exec(text || "");
                        if(!marker) return;
                        var at = marked.indexOf(marker[0]), end = marked.indexOf("]]>", at);
                        for(var start = marked.lastIndexOf("<![CDATA[", at); start !== -1 && end !== -1; start = start > 0 ? marked.lastIndexOf("<![CDATA[", start - 1) : -1){
                            if(marked.indexOf("]]>", start) !== end) break;
                            if(cdata_text(as_comments(marked.slice(start + 9, end))) !== text) continue;
                            spans.push([start, end + 3]);
                            return;
                        }
                    },
                    pi: function(name, text){
                        var marker = either.exec(text || "");
                        if(!marker) return;
                        var at = marked.indexOf(marker[0]), longest = name.length + text.length + 5;
                        for(var start = marked.lastIndexOf("<?" + name, at); start !== -1; start = start > 0 ? marked.lastIndexOf("<?" + name, start - 1) : -1){
                            for(var end = marked.indexOf(">", at), last = false; !last; end = marked.indexOf(">", end + 1)){
                                last = end === -1;
                                var stop = last ? marked.length : end + 1, token = as_comments(marked.slice(start, stop)) + (last ? ">" : "");
                                if(token.length > longest) break;
                                var read = INSTRUCTION.exec(token);
                                if(!read || read[1] !== name || read[2] !== text) continue;
                                spans.push([start, stop]);
                                return;
                            }
                        }
                    }
                }, editor.schema).parse(as_comments(marked));
                var written = "", last = 0;
                tinymce.each(spans, function(span){
                    written += marked.slice(last, span[0]) + markers.marker_for(parts, markers.as_written(marked.slice(span[0], span[1]), parts));
                    last = span[1];
                });
                return written + marked.slice(last);
            };
            var protect = function(content, raw, kept){
                var comments = [], parts = [];
                var copy = hidden.marked(content, [PROTECTED_COMMENT], comments);
                var matched = hidden_matches(editor, hidden, copy, raw, kept);
                var marked = tag_ends_given_back(editor, markers, sentinels, markers.marked(copy, patterns, parts, [hidden]), parts, function(text){
                    return hidden.as_written(text, comments);
                });
                marked = instructions_kept(marked, parts, comments);
                return hidden.as_written(markers.as_written(marked, parts, function(part){
                    return "<!--mce:protected " + escape(hidden.as_written(part, comments, matched)) + "-->";
                }), comments);
            };
            editor.on("PostRender", function(){
                editor.settings.protect = [];
                editor.on("BeforeSetContent", function(e){
                    if(typeof e.content === "string") e.content = protect(e.content, e.format === "raw", e.kept_parts);
                });
            });
            editor.on("remove", function(){ editor.settings.protect = patterns; });
        }

        // The protect setting writes each match as a comment. In a comment of the content, the end of
        // that comment also ends the comment around it. For this reason, the listener writes each
        // comment with a match as one protected part, before matches_protected_once writes the
        // matches. TinyMCE gives back that part as it was written.
        //
        // The listener finds the comments as a browser reads them: DOMParser reads a copy where each
        // match is a marker. Thus a comment counts also where the editor reads raw text, for example
        // in the title or the style of an svg. There a filter of protected_parts_kept gives back the
        // part as it was written. The protected part writes each character as a "%" code, so that
        // protected_parts_kept can tell it from a match.
        //
        // A browser can end a comment in a match, for example at a "-->". Thus the listener keeps a
        // comment only when DOMParser also reads that comment in the content. A comment can also start
        // at a "<!--" in a match, or at a "<!--" that a match holds only a part of. That comment
        // counts only when the content after the match ends it before the next "<". A "<!--" that
        // starts with the "<!" of the content needs no such end. A match can also hold the end of a
        // comment, or only a part of it, and the protected part then holds that match.
        //
        // DOMParser runs no script and loads nothing. It reads the content of a noscript element as
        // markup, but a page and the editor read it as raw text. There the filter also gives back the
        // part as it was written. The listener runs before page_break_separators_kept, so a page break
        // separator in such a comment stays in it.
        var protected_comments_kept = function(editor){
            var patterns = editor.settings.protect;
            if(!patterns) return;
            // unescape() reads "%" and two hex digits, or "%u" and four hex digits.
            var encoded = function(text){
                return text.replace(/[\s\S]/g, function(character){
                    var code = character.charCodeAt(0).toString(16).toUpperCase();
                    return code.length > 2 ? "%u" + ("000" + code).slice(-4) : "%" + ("0" + code).slice(-2);
                });
            };
            // The text of a match outside the comments of a protected part gets "%u" and four hex
            // digits for each character. KEPT_TEXT of protected_parts_kept finds that text.
            var outside = function(text){
                return text.replace(/[\s\S]/g, function(character){
                    return "%u" + ("000" + character.charCodeAt(0).toString(16).toUpperCase()).slice(-4);
                });
            };
            // A browser reads a CR, or a CR and a LF, as one LF. It reads a NUL in a comment as the
            // replacement character (U+FFFD).
            var as_read = function(text){ return text.replace(/\r\n?/g, "\n").replace(/\0/g, String.fromCharCode(0xFFFD)); };
            // The texts of the comments, as a browser reads the content. The content of a template
            // element is not in the tree of the document, so the walk goes through it too.
            // With instructions, the texts also give each processing instruction, with its name:
            // a browser can make a node of a processing instruction.
            var browser_comments = function(content, instructions){
                var texts = [];
                var walk = function(node){
                    for(var child = node.firstChild; child; child = child.nextSibling){
                        if(child.nodeType === 8) texts.push(child.data);
                        if(instructions && child.nodeType === 7) texts.push(child.target + child.data);
                        if(child.nodeName === "TEMPLATE" && child.content) walk(child.content);
                        walk(child);
                    }
                };
                walk(new DOMParser().parseFromString(content, "text/html"));
                return texts;
            };
            // The copy also hides each comment of the protect setting, for example after an undo. Such a
            // comment holds a match, but it is no comment of the content. A pattern cannot match in such
            // a comment, as in matches_protected_once. Each form of that comment starts with no letter,
            // so its marker starts with "0". Thus DOMParser reads a "<" before it as text, as a browser
            // reads a "<" before that comment.
            var markers = match_markers("protectedcomment", true), hidden = match_markers("protectedcommenthidden", true);
            var sentinels = match_markers("protectedcommenttagend");
            var either = new RegExp(markers.found.source + "|" + hidden.found.source);
            // The "<!--" and the hidden marker that end the text of a comment.
            var HIDDEN_END = new RegExp("<!--(" + hidden.found.source + ")$");
            // The start and the end in the copy of the comment with the text "text", or null. The first
            // marker of the text is in the copy only one time. Before that marker, the text is the copy
            // after a "<!--". A text that no "<!--" starts, for example of "<!x>", gives null. After
            // the marker, the text is the copy up to "-->" or "--!>". A browser also ends a comment at the
            // end of the content, after the text or after "-", "--" or "--!". Then open is true.
            // With closed, the text holds the end of the comment, and no "-->" comes after it.
            var comment_in = function(copy, text, closed){
                var k = text.search(markers.found), before = text.slice(0, k), after = text.slice(k);
                var at = copy.indexOf(after.match(markers.found)[0]), start = -1;
                for(var s = at < 4 ? -1 : copy.lastIndexOf("<!--", at - 4); s >= 0; s = s > 0 ? copy.lastIndexOf("<!--", s - 1) : -1){
                    if(as_read(copy.slice(s + 4, at)) === before){ start = s; break; }
                }
                if(start === -1) return null;
                // A CR and a LF in the copy are one LF in the text.
                for(var end = at + after.length, last = end + after.split("\n").length - 1; end <= last; end++){
                    if(as_read(copy.slice(at, end)) !== after) continue;
                    if(closed) return {start: start, end: end, open: false};
                    var closing = copy.slice(end).match(/^(?:--!?>|--!?$|-?$)/);
                    if(closing) return {start: start, end: end + closing[0].length, open: closing[0].slice(-1) !== ">"};
                }
                return null;
            };
            // The start in the part of the comment that a browser starts in the part and that the part
            // does not close, or -1. before gives the copy before the part, with each match as it was
            // written. A browser starts no comment at a "<!--" in a tag or in the text from "<?" to
            // the next ">", for example. When the last "<!--" of the part has an end after it, the
            // part closes each comment. Otherwise DOMParser reads that copy and the part, with the
            // marker after them. A browser ends a comment that nothing closes at the end of the text.
            // Thus that comment ends with the marker, and its text gives its start in the part.
            //
            // The text of a protect comment in the part ends a comment too. For that read,
            // with_ends writes each hidden comment of the part as a comment.
            var open_comment = function(before, part, marker, with_ends){
                var last = part.lastIndexOf("<!--");
                if(last === -1 || COMMENT_END.test(part.slice(last + 4))) return -1;
                var texts = browser_comments(before() + with_ends(part) + marker);
                for(var i = part.indexOf("<!--"); i !== -1; i = part.indexOf("<!--", i + 4)){
                    if(texts.indexOf(as_read(part.slice(i + 4)) + marker) !== -1) return i;
                }
                return -1;
            };
            // A marker with the text around it that can be a part of a "<!--" or the end of an empty
            // comment. Before the marker, that is "<", "<!" or "<!-". After it, that is at most four
            // "!" and "-" characters, and a ">".
            var marker_and_edges = new RegExp("(<(?:!-?)?)?" + markers.found.source + "([!-]{0,4}>?)", "g");
            // The rest of a "<!--" when the part ends with its first characters and the text after the
            // part starts with that rest, or "".
            var comment_start_rest = function(part, after){
                for(var n = 3; n > 0; n--){
                    if(part.slice(-n) === "<!--".slice(0, n) && after.indexOf("<!--".slice(n)) === 0) return "<!--".slice(n);
                }
                return "";
            };
            // The markup that a browser leaves open at the end of the text, or null. text gives
            // the text of that markup. With comment, the markup is a comment, which ends at a
            // "-->". Other markup ends at the next ">": a comment with no "<!--", for example
            // from "<!x", and a processing instruction.
            //
            // DOMParser reads the text with the marker and a ">" after it. That ">" does not end
            // a comment, so the text of an open comment ends with both. It ends the other
            // markup, whose text then ends with the marker. A browser drops a processing
            // instruction that nothing ends, so the read needs that ">".
            //
            // A browser starts such markup only at "<!", "<?" or "</". Nothing is open when a ">"
            // comes after the last of them, and an end of a comment comes after the last "<!--".
            // Then DOMParser does not read the text, which saves one read for each match.
            var open_markup = function(text, marker){
                var last = text.lastIndexOf("<!--"), start = Math.max(text.lastIndexOf("<!"), text.lastIndexOf("<?"), text.lastIndexOf("</"));
                if(start === -1 || (text.indexOf(">", start) !== -1 && (last === -1 || COMMENT_END.test(text.slice(last + 4))))) return null;
                var texts = browser_comments(text + marker + ">", true), end = marker + ">";
                for(var i = 0; i < texts.length; i++){
                    if(texts[i].slice(-end.length) === end) return {text: texts[i].slice(0, -end.length), comment: true};
                    if(texts[i].slice(-marker.length) === marker) return {text: texts[i].slice(0, -marker.length), comment: false};
                }
                return null;
            };
            // Whether a browser reads markup after the text: DOMParser reads a comment that starts
            // there. It reads none in a tag, in a comment or in raw text.
            var markup_read_after = function(text, marker){ return browser_comments(text + "<!--" + marker).indexOf(marker) !== -1; };
            // A read of DOMParser costs the length of its text, and each read here asks about the end of
            // a text. Thus a read takes only the text after a safe place. A browser reads markup at
            // that place, in HTML elements of the body. It then reads the comments and the other markup
            // after that place as it reads them at the start of a text. A frameset and a select element
            // change that read, so content with one of them has no safe place.
            //
            // WINDOW gives the length of the text after which the listener looks for the next safe place.
            var WINDOW = 4096, HTML_ELEMENT = "http://www.w3.org/1999/xhtml", NO_SAFE_PLACE = /<(?:frameset|select)/i;
            var safe_after = function(text, marker){
                var read = new DOMParser().parseFromString(text + "<!--" + marker + "-->", "text/html");
                var comments = read.createTreeWalker(read, NodeFilter.SHOW_COMMENT), node = null;
                while(comments.nextNode()) if(comments.currentNode.data === marker) node = comments.currentNode.parentNode;
                while(node && node !== read.body && node.namespaceURI === HTML_ELEMENT) node = node.parentNode;
                return !!node && node === read.body;
            };
            // A text that grows, for the reads of DOMParser. text gives it from its last safe place.
            // The search for that place reads the text that as_read_by writes. It starts at the last
            // ">" of the text. After a search, the next search waits for WINDOW more characters,
            // and for a quarter more of a long text. Thus the searches of a text with no safe place
            // read a few times its length, not the square of it.
            //
            // tag_can_be_open makes the first test of open_tag for that text with more text after
            // it. Content with no safe place gives a long text, so the test reads each part of the
            // text one time only. tail gives the text after the last ">". unread gives the text
            // before that ">" that the test did not read. END_IN_QUOTES can match only from a start
            // in the text that it did not read. After an earlier start, a ">" outside a quoted
            // value came first.
            var read_text = function(windows, as_read_by, marker){
                var text = "", next = WINDOW, tail = "", unread = "", quoted = false;
                var reader = {
                    add: function(more){
                        var end = more.lastIndexOf(">") + 1;
                        text += more;
                        if(end) unread += tail + more.slice(0, end);
                        tail = end ? more.slice(end) : tail + more;
                    },
                    text: function(){
                        if(!windows || text.length < next) return text;
                        for(var cut = text.lastIndexOf(">") + 1, tries = 0; cut && tries < 3; cut = text.lastIndexOf(">", cut - 2) + 1, tries++){
                            if(!safe_after(as_read_by(text.slice(0, cut)), marker)) continue;
                            text = text.slice(cut);
                            var end = text.lastIndexOf(">") + 1;
                            unread = text.slice(0, end);
                            tail = text.slice(end);
                            quoted = false;
                            break;
                        }
                        next = text.length + Math.max(WINDOW, text.length >> 2);
                        return text;
                    },
                    tag_can_be_open: function(more){
                        reader.text();
                        var end = more.lastIndexOf(">") + 1;
                        if(TAG_START.test(end ? more.slice(end) : tail + more)) return true;
                        quoted = quoted || (unread !== "" && END_IN_QUOTES.test(unread));
                        unread = "";
                        return quoted || (end > 0 && END_IN_QUOTES.test(tail + more.slice(0, end)));
                    }
                };
                return reader;
            };
            // The place in the text after the end tag or the doctype that starts the text, or -1 when
            // the text does not end that markup. A doctype ends at the first ">". An end tag ends at
            // the first ">" that is in no quoted attribute value. A quote starts such a value only
            // after the "=" of an attribute, as the HTML standard says. A start tag ends as an end
            // tag does.
            //
            // state gives the place in the end tag: the tag name (T), before an attribute name (B), an
            // attribute name (A), after an attribute name (F), before an attribute value (V), or an
            // unquoted attribute value (U).
            //
            // tag_walk reads a tag up to the place upto. It gives the place after the ">" that ends the tag
            // before that place, or -1, and whether that place is in a quoted attribute value.
            var tag_walk = function(text, upto){
                var state = "T", quote = "";
                for(var i = text.charAt(1) === "/" ? 2 : 1; i < upto; i++){
                    var character = text.charAt(i);
                    if(quote){
                        if(character !== quote) continue;
                        quote = "";
                        state = "B";
                        continue;
                    }
                    if(character === ">") return [i + 1, false];
                    var space = /[\t\n\f\r ]/.test(character);
                    if(state === "V"){
                        if(character === "\"" || character === "'") quote = character;
                        else if(!space) state = "U";
                    } else if(state === "U"){
                        if(space) state = "B";
                    } else if(character === "/") state = "B";
                    else if(space) state = state === "A" || state === "F" ? "F" : "B";
                    else if(character === "=" && (state === "A" || state === "F")) state = "V";
                    else if(state !== "T") state = "A";
                }
                return [-1, quote !== ""];
            };
            var markup_end = function(text){
                return text.charAt(1) === "!" ? text.indexOf(">") + 1 || -1 : tag_walk(text, text.length)[0];
            };
            var in_quoted_value = function(text, place){ return tag_walk(text, place)[1]; };
            // The places of a text where an end tag with a name or a doctype can start.
            var tag_starts = function(text){
                var places = [];
                text.replace(/<\/[a-z]|<!doctype/gi, function(start, at){
                    places.push(at);
                    return start;
                });
                return places;
            };
            // The end tag or the doctype that a browser leaves open at the end of the text: its number
            // in tag_starts, or -1. A browser makes no node of them, so open_markup gives null there.
            // An end tag is open there only with text after its name. A browser reads a "<!--" in
            // that markup as text of the markup.
            //
            // The text after the start of that markup does not end it, and a browser reads markup at
            // that start. It reads none there when the text before leaves other markup open.
            //
            // A text can leave such markup open in two cases only: the markup starts after the last ">"
            // of the text, or a quoted attribute value of an end tag holds a ">". The first line tests
            // both, because the search of each start costs much more for a long text. With tested,
            // the caller made that test.
            var TAG_START = /<\/[a-z]|<!doctype/i, END_IN_QUOTES = /<\/[a-z][^>]*=[\t\n\f\r ]*(?:"[^"]*>|'[^']*>)/i;
            var open_tag = function(text, marker, tested){
                var after_last_end = tested ? 0 : text.lastIndexOf(">") + 1;
                if(!tested && !TAG_START.test(text.slice(after_last_end)) && !END_IN_QUOTES.test(text.slice(0, after_last_end))) return -1;
                var starts = tag_starts(text);
                for(var i = 0; i < starts.length; i++){
                    if(markup_end(text.slice(starts[i])) === -1 && markup_read_after(text.slice(0, starts[i]), marker)) return i;
                }
                return -1;
            };
            // The first "<!", "<?" or "</" of a text after its last ">": "<!--" for the start of a
            // comment, MARKUP for another start, and "" for none. Markup other than a comment ends
            // at the next ">". Thus such markup can be open at the end of the text only with MARKUP.
            // After a "<!--", a comment is open there, and no other markup starts in a comment.
            //
            // The answer can also be the "<", the "<!" or the "<!-" that ends the text: the text
            // after it decides. state gives the answer for the text before. Thus each call reads
            // only the new text.
            var MARKUP = "markup";
            var start_after_end = function(state, text){
                var end = text.lastIndexOf(">");
                if(end !== -1){
                    state = "";
                    text = text.slice(end + 1);
                }
                if(state === "<!--" || state === MARKUP) return state;
                var tail = state + text, at = tail.search(/<[!?\/]/);
                if(at === -1) return tail.slice(-1) === "<" ? "<" : "";
                var start = tail.substr(at, 4);
                return "<!--".indexOf(start) === 0 ? start : MARKUP;
            };
            // A "<!--" after a "<!", a "<?" or a "</", with no ">" between them. A browser can read
            // that "<!--" as text of the markup that starts there.
            var COMMENT_START_IN_MARKUP = /<[!?\/][^>]*<!--/;
            // A "<!--" after an end tag that has the quote of an attribute value before its first ">".
            // A ">" in that value does not end the end tag, so a browser can read that "<!--" as text
            // of the end tag.
            var COMMENT_START_AFTER_QUOTE = /<\/[a-z][^>]*=[\t\n\f\r ]*["'][\s\S]*<!--/i;
            // A processing instruction at the start of a text, as the parser of the editor reads it.
            var INSTRUCTION_OF_EDITOR = /^<\?[^\s\/<>]+[\s\S]*?[?\/]>/;
            // A CDATA section at the start of a text, as the parser of the editor reads it.
            var CDATA_OF_EDITOR = /^<!\[CDATA\[[\s\S]*?\]\]>/;
            // The start tag of an element with raw text, at the start of a text. A browser reads the content
            // after that tag as text, up to the end tag of the element. A plaintext element has no end tag.
            var RAW_TEXT_TAG = /^<(script|style|textarea|title|xmp|iframe|noembed|noframes)[\t\n\f\r \/>]/i;
            // The start tag of a plaintext element. A browser reads all the content after it as text.
            var PLAINTEXT_TAG = /^<plaintext[\t\n\f\r \/>]/i;
            // The comment that a browser leaves open at the end of the text, or null. DOMParser reads
            // the text with only the marker after it. Thus a comment with no "<!--" is a comment here
            // too, and a processing instruction is none: a browser drops one that nothing ends.
            var open_at_end = function(text, marker){
                var texts = browser_comments(text + marker);
                for(var i = 0; i < texts.length; i++){
                    if(texts[i].slice(-marker.length) === marker) return {text: texts[i].slice(0, -marker.length), comment: true};
                }
                return null;
            };
            // The "!" and "-" characters at the end of the part, or "". Those characters count only
            // when the text after the part goes on to a ">", as in the end of a comment.
            // The part can hold the end of a comment that is open before it.
            var COMMENT_END_IN_PART = /^-?!?>|--!?>/;
            var comment_end_start = function(part, after){
                return /^[!-]*>/.test(after) ? /[!-]*$/.exec(part)[0] : "";
            };
            // The protected parts of each write of one task. insertContent writes two times in one
            // task: the editor reads the first write, and then writes its markup, with each protected
            // part. A pattern can have its first match there, for example after the editor adds the
            // quotation marks of an attribute, and that match can hold a protected part.
            // Markup that nothing ends goes on to the end of the content, and its part can have no end.
            // The editor then writes the closing tags of its open elements after that part. A browser
            // reads those tags as text of the open markup, so the next save reads other content. For
            // this reason, a read removes the closing tags after such a part. open_texts gives the text
            // of the last such parts as it was written. The listener is added at init, so that it runs
            // after the listeners that give other text back, for example a page break separator.
            var open_texts = [], CLOSING_TAGS = /^(?:\s*<\/[A-Za-z][^<>]*>)*\s*$/;
            editor.on("init", function(){
                editor.on("GetContent", function(e){
                    if(typeof e.content !== "string" || e.format !== "html") return;
                    tinymce.each(open_texts, function(text){
                        var at = e.content.lastIndexOf(text);
                        if(at !== -1 && CLOSING_TAGS.test(e.content.slice(at + text.length))) e.content = e.content.slice(0, at + text.length);
                    });
                });
            });
            // A start tag that the editor does not read can be the tag of an element that the editor
            // keeps. The editor then gets a start tag of that element with the attribute
            // data-mce-kept-tag, and the end tag of the content ends that element. A read writes the tag
            // as it was written in the place of that start tag, and the end tag with the name as it was
            // written. It writes no end tag for an element that the content does not end, when nothing
            // follows that element in the editor. kept_tags gives the tag, the name and whether the
            // content ends the element, for each value of the attribute. The value
            // starts with random letters, so that an element from another editor gets no tag of this
            // editor.
            var kept_tags = Object.create(null), tag_ids = Object.create(null), tag_count = 0, tags_read = null;
            var tag_prefix = Math.random().toString(36).slice(2).replace(/[^a-z]/g, "") + "t";
            var tag_id = function(text, name, closed, tag_at, masked, matches){
                var key = (closed ? "1" : "0") + tag_at + " " + text + " " + masked;
                if(tag_ids[key] === undefined){
                    tag_ids[key] = tag_prefix + tag_count++;
                    kept_tags[tag_ids[key]] = {text: text, name: name, closed: closed, tag_at: tag_at, masked: masked, matches: matches, read: null};
                }
                return tag_ids[key];
            };
            // The editor gives no content when its body holds only one empty paragraph. An element of a
            // kept tag can be that paragraph: the read then gives the tag and its end tag.
            editor.on("GetContent", function(e){
                var body = e.settle_body || editor.getBody(), only = e.content === "" && e.format === "html" && body.children.length === 1 && body.firstElementChild;
                var tag = only && !only.children.length && !/\S/.test(only.textContent) && kept_tags[only.getAttribute("data-mce-kept-tag")];
                if(tag) e.content = tag.text + "</" + tag.name + ">";
            });
            // The editor can change the element of a kept tag: an attribute, for example the address of a
            // link, or the name, for example at a change of the block format. The check before a write
            // gives the name and the attributes that a read gives for the element as it was written:
            // read_of gives them, and kept_tags keeps them. A read compares them with the element of the
            // editor, and writes each difference into the tag as it was written. The matches and the
            // other attributes of the tag stay as they were written. An attribute of the editor is not
            // compared.
            var read_of = function(node){
                var read = {name: node.name, attributes: Object.create(null)};
                tinymce.each(node.attributes || [], function(attribute){
                    if(/^data-mce-/.test(attribute.name)) return;
                    // A comment of the protect setting in a value counts as its match.
                    var value = String(attribute.value === undefined ? "" : attribute.value).replace(PROTECTED, function(comment, part){ return unescape(part); });
                    // protected_parts_kept can write a token in the place of a match before this filter runs.
                    read.attributes[attribute.name] = value_tokens.get(editor) ? value_tokens.get(editor)(value) : value;
                });
                return read;
            };
            // The attributes of a start tag as a browser reads them: the place after the name of the tag,
            // and the name, the start, the end and the place of the value of each attribute.
            var tag_attributes = function(text){
                var at = /^<[^\t\n\f\r \/>]*/.exec(text)[0].length, read = {name_end: at, spans: []};
                while(at < text.length){
                    at += /^[\t\n\f\r \/]*/.exec(text.slice(at))[0].length;
                    if(at >= text.length || text.charAt(at) === ">") break;
                    var span = {start: at, value: null};
                    at += /^=?[^\t\n\f\r \/>=]*/.exec(text.slice(at))[0].length;
                    span.name = text.slice(span.start, at).toLowerCase();
                    var equals = /^[\t\n\f\r ]*=[\t\n\f\r ]*/.exec(text.slice(at));
                    if(equals){
                        at += equals[0].length;
                        var quote = text.charAt(at), close = quote === "\"" || quote === "'" ? text.indexOf(quote, at + 1) : -1;
                        var value_end = close !== -1 ? close + 1 : at + /^[^\t\n\f\r >]*/.exec(text.slice(at))[0].length;
                        span.value = [at, value_end];
                        at = value_end;
                    }
                    span.end = at;
                    read.spans.push(span);
                }
                return read;
            };
            // The text of a kept tag with the changes of the editor, or null when the editor changed
            // nothing. now gives the name and the attributes of the element at this read. A changed
            // value takes the place of the value of the first attribute of that name in the tag. A new
            // attribute goes after the last attribute of the tag.
            var changed_tag = function(tag, now){
                // A match in the tag can hold a ">" or a quote. Thus the search reads the tag with letters in
                // the place of each match, as kept_tags gives it.
                var written = tag.text.slice(tag.tag_at), read = tag_attributes(tag.masked.length === written.length ? tag.masked : written);
                var was = tag.read, edits = [], added = "", names = Object.create(null), name;
                var encode = tinymce.html.Entities.getEncodeFunc(editor.settings.entity_encoding || "named", editor.settings.entities);
                // A changed value with the matches that the tag had in that attribute. A match that the new
                // value still holds stays as it was written. The value gets the quotation mark that no such
                // match holds. A match stays as it was written, also when it holds the mark of the value.
                var value_text = function(held, value){
                    var pieces = [], from = 0, double = false, single = false;
                    for(var h = 0; h < held.length; h++){
                        var found = held[h] ? value.indexOf(held[h], from) : -1;
                        if(found === -1) continue;
                        pieces.push(value.slice(from, found), held[h]);
                        double = double || held[h].indexOf("\"") !== -1;
                        single = single || held[h].indexOf("'") !== -1;
                        from = found + held[h].length;
                    }
                    pieces.push(value.slice(from));
                    var quote = double && !single ? "'" : "\"", text = "";
                    for(var p = 0; p < pieces.length; p++){
                        var piece = p % 2 ? pieces[p] : encode(pieces[p], true);
                        text += quote === "'" ? piece.replace(/'/g, "&#39;") : piece;
                    }
                    return quote + text + quote;
                };
                for(name in was.attributes) names[name] = true;
                for(name in now.attributes) names[name] = true;
                for(name in names){
                    var value = now.attributes[name], span = null;
                    if(value === was.attributes[name]) continue;
                    for(var s = 0; s < read.spans.length && !span; s++) if(read.spans[s].name === name) span = read.spans[s];
                    var text = value === undefined ? "" : value_text((tag.matches && tag.matches[name]) || [], value);
                    if(value === undefined){
                        if(span) edits.push([span.start - /[\t\n\f\r ]*$/.exec(written.slice(0, span.start))[0].length, span.end, ""]);
                    } else if(!span) added += " " + name + "=" + text;
                    else if(span.value) edits.push([span.value[0], span.value[1], text]);
                    else edits.push([span.end, span.end, "=" + text]);
                }
                var last = read.spans.length ? read.spans[read.spans.length - 1].end : read.name_end;
                if(added) edits.push([last, last, added]);
                if(now.name !== was.name) edits.push([1, read.name_end, now.name]);
                if(!edits.length) return null;
                edits.sort(function(a, b){ return b[0] - a[0] || b[1] - a[1]; });
                tinymce.each(edits, function(edit){ written = written.slice(0, edit[0]) + edit[2] + written.slice(edit[1]); });
                return tag.text.slice(0, tag.tag_at) + written;
            };
            editor.on("PreInit", function(){
                editor.serializer.addAttributeFilter("data-mce-kept-tag", function(nodes){
                    for(var n = 0; n < nodes.length; n++){
                        var node = nodes[n], value = node.attr("data-mce-kept-tag"), tag = kept_tags[value];
                        node.attr("data-mce-kept-tag", null);
                        // The check before a write counts the elements that a read gives.
                        // It also gives the text of the node before each element.
                        if(tags_read){
                            tags_read[value] = (tags_read[value] || 0) + 1;
                            if(node.prev && typeof node.prev.value === "string") tags_read["prev " + value] = (tags_read["prev " + value] || "") + node.prev.value;
                            if(!tags_read["tag " + value]) tags_read["tag " + value] = read_of(node);
                        }
                        if(tag === undefined || tags_read) continue;
                        var start = new tinymce.html.Node("#text", 3), end = new tinymce.html.Node("#text", 3);
                        start.raw = end.raw = true;
                        var now = read_of(node);
                        start.value = (tag.read && changed_tag(tag, now)) || tag.text;
                        end.value = "</" + (tag.read && tag.read.name !== now.name ? now.name : tag.name) + ">";
                        node.parent.insert(start, node, true);
                        if(!editor.schema.getShortEndedElements()[node.name] && (tag.closed || node.next)) node.parent.insert(end, node, false);
                        node.unwrap();
                    }
                });
            });
            var task_parts = null;
            var kept_written = function(e){
                if(typeof e.content !== "string") return false;
                if(!task_parts){
                    task_parts = [];
                    Promise.resolve().then(function(){ task_parts = null; });
                }
                // The event gives matches_protected_once the protected parts of this task. Thus that
                // listener can tell them from the text of a protect comment in the content.
                var kept_parts = e.kept_parts = task_parts;
                var parts = [], protect_comments = [];
                var as_written = function(text){ return hidden.as_written(markers.as_written(text, parts), protect_comments); };
                // A text with each hidden comment as a comment of its marker, for DOMParser. Thus such
                // a comment ends a comment that holds it, as its "-->" does in the content. The form
                // with "&lt;" is text for a browser, and stays a marker. ends_comment gives the
                // markers that are a comment there.
                var ends_comment = Object.create(null);
                var with_comment_ends = function(text){
                    return hidden.as_written(text, protect_comments, function(comment, marker){
                        if(comment.indexOf("<!--") !== 0) return marker;
                        ends_comment[marker] = true;
                        return "<!--" + marker + "-->";
                    });
                };
                // The copy marks each match, also each match after the first of a string or of a pattern
                // without the "g" flag. Otherwise matches_protected_once skips the first match in a kept
                // comment, and writes the next match in a comment that this listener did not keep.
                // The search reads one character in the place of a hidden comment, as
                // matches_protected_once does.
                var hidden_copy = hidden.marked(e.content, [PROTECTED_COMMENT], protect_comments);
                var copy = markers.marked(hidden_copy, patterns, parts, [hidden], true);
                if(!parts.length) return;
                // A match can start with the end of a tag, or end with the start of a tag. Those
                // characters stay in the copy, as in matches_protected_once. Thus DOMParser reads
                // that tag, and a comment after it.
                var given = Object.create(null), any_given = false;
                copy = tag_ends_given_back(editor, markers, sentinels, copy, parts, function(text){
                    return hidden.as_written(text, protect_comments);
                }, given);
                for(var given_marker in given) any_given = true;
                // A match can hold a "<!--" that the match does not close. A browser can start a comment
                // there, and that comment ends after the match. In the copy, the marker hides that "<!--".
                // For this reason, the copy writes such a match as the marker of its head, the "<!--" and
                // the marker of its tail. heads gives the marker of the head for the marker of the tail.
                // A match can also end with the first characters of a "<!--". The copy then writes the
                // whole "<!--" after the marker of the head, and the tail is empty.
                // A match can also start with the last characters of a "<!--". When a browser starts a
                // comment there, the text of the match starts with that "<!--".
                // The copy cannot show a comment that the match closes, or an empty comment. There the
                // text with the comment gets one marker, and that marker is a protected part. whole
                // lists those markers.
                var heads = Object.create(null), whole = [], inner = Object.create(null);
                // from and to give the comment in the text. Without to, the comment ends the text.
                var as_whole = function(text, from, to){
                    var marker = markers.marker_for(parts, text);
                    whole.push(marker);
                    inner[marker] = [from, to === undefined ? text.length : to];
                    return marker;
                };
                // Two matches can share a "<!--": the first match ends with its first characters, and
                // the match after it starts with the rest. The first match then writes the whole "<!--".
                // taken gives the number of characters that it took from the match after it.
                //
                // A match can also hold only a part of the end of a comment, "-->" or "--!>". When the
                // match ends with the first characters of that end, the copy writes those characters
                // after the marker, and DOMParser reads the end.
                //
                // A comment can also end in a match: the match holds the end, or starts with its last
                // characters. The copy then writes the match up to that end before the marker. The
                // protected part of that comment then goes on to the end of the match. ends lists
                // those matches.
                var taken = Object.create(null), ends = [];
                // A "<!--" in a match starts a comment only when the content after the match ends
                // that comment. A match must hold no character of that end, and no "<" of the
                // content can come before it. Otherwise the match is code for the editor, and the
                // listener reads no comment there. code gives the place
                // of that "<!--" in the part of a marker. as_code writes such a part with a space in
                // the place of the "<", so that DOMParser starts no comment there. masked hides a
                // part, so that only the characters of the content show.
                var code = Object.create(null), has_code = false;
                var as_code = function(part, marker){
                    return code[marker] === undefined ? part : part.slice(0, code[marker]) + " " + part.slice(code[marker] + 1);
                };
                var masked = function(part){ return part.replace(/[\s\S]/g, String.fromCharCode(1)); };
                // A text of the copy with each match and each hidden comment as it was written. A
                // "<!--" that is code in a match starts no comment there.
                var as_code_written = function(text){ return hidden.as_written(markers.as_written(text, parts, as_code), protect_comments); };
                // The copy before a place, as it was written. The places come in their order, so
                // each call writes only the copy after the place of the call before.
                //
                // The content can hold the text of a protect comment in a comment, for example
                // after a save that broke that comment. The "-->" of that text ends the comment.
                // A hidden comment as a marker hides that end from DOMParser, and the comment
                // stays open.
                //
                // written_tail says whether markup other than a comment can be open at the end of
                // that copy, as in start_after_end.
                //
                // DOMParser reads that copy from its last safe place.
                var windows = !NO_SAFE_PLACE.test(e.content), probe = sentinels.marker_for([], "");
                var written_to = 0, written_copy = read_text(windows, function(text){ return text; }, probe), written_tail = "";
                var copy_before = function(at){
                    var text = as_code_written(copy.slice(written_to, at));
                    written_copy.add(text);
                    written_tail = start_after_end(written_tail, text);
                    written_to = at;
                };
                // The copy before a place, as this step writes it, from its last safe place.
                var shown_to = 0, shown_copy = read_text(windows, with_comment_ends, probe);
                copy = copy.replace(marker_and_edges, function(found, first, letters, after, at){
                    first = first || "";
                    shown_copy.add(copy.slice(shown_to, at));
                    shown_to = at + found.length;
                    var marker = found.slice(first.length, found.length - after.length), part = markers.as_written(marker, parts);
                    // The marker of the copy and the length of its part. The steps below can cut the part.
                    var own = marker, own_length = part.length;
                    // The text of the content between the copy before the match and the part.
                    var skipped = part.slice(0, taken[marker] || 0);
                    if(skipped){
                        part = part.slice(skipped.length);
                        marker = markers.marker_for(parts, part);
                    }
                    var before = function(){
                        copy_before(at);
                        return written_copy.text() + hidden.as_written(skipped, protect_comments);
                    };
                    // The marker right after the text, and the text of the content after the part.
                    var follower = after.slice(-1) === ">" ? null : markers.at_start(copy.slice(at + found.length));
                    var follower_text = follower ? markers.as_written(follower, parts) : "", ahead = after + follower_text;
                    var joined = first !== "" && first + part.slice(0, 4 - first.length) === "<!--" &&
                        browser_comments(before() + "<!--" + marker).indexOf(marker) !== -1;
                    // The end in the part of a comment that a browser leaves open before the part.
                    // closing is the part up to that end. The end is a "-->" or a "--!>" in the
                    // part, or its last characters at the start of the part. A comment with no text
                    // also ends at a ">" or a "->" at the start of the part. The first place after
                    // which DOMParser reads the marker outside a comment is the end.
                    //
                    // A hidden comment in the part is text of the match, and its "-->" ends that
                    // comment too. hidden_ends gives the place after each such comment.
                    //
                    // Other markup can be open before the part: a comment with no "<!--", or a
                    // processing instruction. It ends at a ">" of the part, also with no "--"
                    // before it.
                    //
                    // An earlier match can hide the start of that markup. The copy then shows no
                    // such markup, and DOMParser reads the text of the part up to that ">" as
                    // content. Then only a comment counts, with or without a "<!--", and only an
                    // end of a comment ends it.
                    var hidden_ends = [];
                    part.replace(hidden.found, function(in_part, letters, place){
                        if(with_comment_ends(in_part) !== in_part) hidden_ends.push(place + in_part.length);
                        return in_part;
                    });
                    // The part can end other markup only when it has a ">", and when that markup can
                    // be open before it. The test of written_tail saves a read of the whole copy for
                    // each match with a ">".
                    var can_end = hidden_ends.length || COMMENT_END_IN_PART.test(part);
                    if(!can_end && !joined && part.indexOf(">") !== -1){
                        copy_before(at);
                        var start_there = start_after_end(written_tail, hidden.as_written(skipped, protect_comments) + first);
                        can_end = start_there === MARKUP || start_there === "<!" || start_there === "<!-";
                    }
                    var open = joined || !can_end ? null : open_markup(before() + first, marker), closing = null;
                    if(open && !open.comment){
                        var in_copy = open_markup(with_comment_ends(shown_copy.text()) + first, marker);
                        if(!in_copy || in_copy.comment) open = hidden_ends.length || COMMENT_END_IN_PART.test(part) ? open_at_end(before() + first, marker) : null;
                    }
                    // An end tag or a doctype can be open before the part too, with no node. A ">" in a
                    // quoted attribute value does not end an end tag, so the test of written_tail does
                    // not count here. The copy must show that markup, as above. tag gives the length of
                    // the copy from the start of that markup to the part.
                    //
                    // written_copy makes the first test of open_tag, so that a match with a ">" does not
                    // read the whole copy before it.
                    var tag = 0;
                    var tag_can_be_open = function(){
                        copy_before(at);
                        return written_copy.tag_can_be_open(hidden.as_written(skipped, protect_comments) + first);
                    };
                    if(!open && !joined && (hidden_ends.length || /<!--|>/.test(part)) && tag_can_be_open() && open_tag(before() + first, marker, true) !== -1){
                        var shown = shown_copy.text() + first, tag_number = open_tag(with_comment_ends(shown), marker);
                        if(tag_number !== -1){
                            tag = shown.length - tag_starts(shown)[tag_number];
                            open = {text: null, comment: false};
                        }
                    }
                    if(open){
                        var places = hidden_ends, at_start = open.comment && /^-?!?>/.exec(part), later = open.comment ? /--!?>/g : />/g, place;
                        if(at_start) places.push(at_start[0].length);
                        while((place = later.exec(part))) places.push(place.index + place[0].length);
                        places.sort(function(a, b){ return a - b; });
                        for(var p = 0; p < places.length && closing === null; p++){
                            // An end tag or a doctype ends where a browser reads markup again.
                            var up_to = part.slice(0, places[p]), read = before() + first + with_comment_ends(up_to);
                            if(tag ? markup_read_after(read, marker) : browser_comments(read + marker + ">", true).join("").indexOf(marker) === -1) closing = up_to;
                        }
                    }
                    var out = "";
                    if(closing !== null){
                        out = first + closing;
                        skipped += out;
                        first = "";
                        part = part.slice(closing.length);
                        marker = markers.marker_for(parts, part);
                    }
                    // The text that takes the place of the part, and the text after it.
                    var written = (function(){
                        // left stays in the copy before the markers.
                        var left = joined ? "" : first, text = joined ? first + part : part;
                        var rest = comment_start_rest(part, ahead), shown;
                        var start = open_comment(function(){ return before() + left; }, text + rest, marker, with_comment_ends);
                        if(start === -1){
                            if(joined){
                                // The comment ends at its first end in the text: a "-->", or
                                // the text of a protect comment.
                                var closed = COMMENT_END.exec(text.slice(4)), to = closed ? 4 + closed.index + closed[0].length : text.length;
                                if(hidden_ends.length) to = Math.min(to, first.length + hidden_ends[0]);
                                return [as_whole(text, 0, to), after];
                            }
                            // A browser reads a "<!--" of the part as text of an end tag or of a doctype
                            // that the part does not end. The editor reads that markup as text, and starts
                            // a comment at that "<!--". Thus the copy shows that "<!--" between two markers,
                            // and the rule for a "<!--" in markup keeps the whole markup.
                            var in_tag = tag && closing === null ? part.indexOf("<!--") : -1;
                            if(in_tag !== -1) return [left + markers.marker_for(parts, part.slice(0, in_tag)) + "<!--" + markers.marker_for(parts, part.slice(in_tag + 4)), after];
                            shown = comment_end_start(part, ahead);
                            return [left + (shown ? markers.marker_for(parts, part.slice(0, part.length - shown.length)) : marker) + shown, after];
                        }
                        // The "<!--" of the copy holds the rest only when the comment starts at the end of the text.
                        var in_comment = text.slice(start + 4), used = start + 4 > text.length ? rest.length : 0, next = after.slice(used);
                        // The rest can go on in the match after the text.
                        var from_follower = Math.max(0, used - after.length);
                        // A browser ends "<!-->" and "<!--->" at once.
                        var end = in_comment.length < 2 && /^-?>/.exec(in_comment + next);
                        if(end){
                            used += end[0].length - in_comment.length;
                            return [left + as_whole(text + after.slice(0, used), start), after.slice(used)];
                        }
                        // A later match can hold that end. The marker of the tail hides it from DOMParser,
                        // so such a match stays one marker.
                        // The search reads the copy after the match in steps, up to a ">" of the copy, until
                        // it finds the first end of a comment. Thus each match does not write the whole
                        // rest of the copy.
                        var later, content_after, ended;
                        for(var rest_from = at + found.length, step = 256; ; step *= 2){
                            var cut = rest_from + step >= copy.length ? -1 : copy.indexOf(">", rest_from + step);
                            later = cut === -1 ? copy.slice(rest_from) : copy.slice(rest_from, cut + 1);
                            content_after = in_comment + next + markers.as_written(later, parts).slice(from_follower);
                            ended = /--!?>/.exec(content_after);
                            if(ended || cut === -1) break;
                        }
                        if(in_comment.length < 2 && /^-?>/.test(content_after)) return [first + marker, after];
                        // The first end of the comment must be in the content after the match, with no
                        // character in a match. No "<" of the content can come before that end. A kept
                        // comment hides each tag in it from the editor, and the save then loses or adds
                        // a closing tag. Without such an end, the match is code, and stays one marker.
                        //
                        // A "<!--" can start with the "<!" of the content, and end with the first
                        // characters of the match. That comment starts in the content, so it needs no
                        // such end. A "<" alone starts no markup, so there the match needs that end.
                        //
                        // The text of a protect comment in the content also ends the comment, as its
                        // "-->" does. The copy has a hidden marker in the place of that text. That
                        // text is no tag, so its "<" does not count. A match can hold that text
                        // too. When that match comes before each other end, a match holds the end.
                        var plain_after = masked(in_comment) + next + markers.as_written(later, parts, masked).slice(from_follower);
                        var ends_it = ended && plain_after.slice(ended.index, ended.index + ended[0].length) === ended[0];
                        var hidden_end = -1, in_match = false;
                        content_after.slice(0, ended ? ended.index : content_after.length).replace(hidden.found, function(in_text, letters, place){
                            if(hidden_end !== -1 || with_comment_ends(in_text) === in_text) return in_text;
                            hidden_end = place;
                            in_match = plain_after.slice(place, place + in_text.length) !== in_text;
                            return in_text;
                        });
                        var end_at = in_match ? -1 : hidden_end !== -1 ? hidden_end : ends_it ? ended.index : -1;
                        var from_content = joined && start === 0 && first.length > 1;
                        if(!from_content && (end_at === -1 || plain_after.slice(0, end_at).indexOf("<") !== -1)){
                            code[marker] = Math.max(start - (text.length - part.length), 0);
                            code[own] = own_length - part.length + code[marker];
                            has_code = true;
                            return [first + marker, after];
                        }
                        shown = comment_end_start(in_comment, next + follower_text.slice(from_follower));
                        var head = markers.marker_for(parts, text.slice(0, start)), tail = markers.marker_for(parts, in_comment.slice(0, in_comment.length - shown.length));
                        heads[tail] = head;
                        if(from_follower) taken[follower] = from_follower;
                        return [left + head + "<!--" + tail + shown, next];
                    })();
                    if(closing !== null) ends.push({marker: markers.at_start(written[0]), text: open.comment ? open.text : null, length: closing.length, own: written[0].length, tag: tag});
                    shown_copy.add(out + written[0] + written[1]);
                    return out + written[0] + written[1];
                });
                // written_before gives the copy before a place as it was written, from the last safe place
                // before it. safe_places gives those places of the copy in their order.
                var safe_places = null;
                var safe_before = function(place){
                    if(!safe_places){
                        safe_places = [0];
                        for(var from = 0, next = windows ? copy.indexOf(">", WINDOW) : -1, tries = 0; next !== -1; next = copy.indexOf(">", next + (tries % 4 ? 1 : WINDOW))){
                            if(!safe_after(as_code_written(copy.slice(from, next + 1)), probe)){
                                tries++;
                                continue;
                            }
                            tries = 0;
                            from = next + 1;
                            safe_places.push(from);
                        }
                    }
                    var low = 0, high = safe_places.length - 1;
                    while(low < high){
                        var middle = (low + high + 1) >> 1;
                        if(safe_places[middle] <= place) low = middle;
                        else high = middle - 1;
                    }
                    return safe_places[low];
                };
                var written_before = function(place){ return as_code_written(copy.slice(safe_before(place), place)); };
                // DOMParser reads the copy with each hidden comment as a comment of its marker.
                //
                // A match can hold the start of markup that a browser leaves open at the end of the
                // match. That markup is a comment with no "<!--", or a processing instruction. The
                // marker hides that start. DOMParser then reads the copy after it as content, and a
                // "<!--" of that markup as the start of a comment.
                //
                // For this reason, a second read takes a copy with that start after the marker. Its
                // comments count first: the first read can find a comment in that markup with the
                // text of a later comment. A match can also hold only the "<" or the "</" of that
                // start, so the test reads the two characters after the match too.
                //
                // A match can also hold the start of a tag: an end tag with a name, a doctype or a
                // start tag. A browser makes no node of a tag that the text leaves open. Thus TAG
                // tests the start, and DOMParser says whether a browser reads markup there.
                //
                // A later match can hold the ">" that ends that markup, with no ">" of the copy before
                // it. That copy then has a ">" before the marker of that match. open_from gives the
                // place in the copy after the match that left the markup open, or -1.
                //
                // One read of DOMParser says for each such start whether a browser reads markup there.
                // For that read, the copy as it was written gets a probe of text before each start.
                // The probe starts with U+E000, which is a part of no markup, so the read of the text
                // around it does not change. A browser reads markup at a probe that is text of an
                // element with no raw text. Thus the cost does not grow with each such match.
                //
                // holds gives the part of each marker, the two characters after it and the start that
                // the second read shows, or null. For a start, it also gives the length of the text
                // with the probes before the part. in_section says whether the last "<![CDATA[" before
                // the probe has no "]]>" after it. states gives HTML or FOREIGN for a start where a
                // browser reads markup. probe_places gives the place of each probe. as_text says whether
                // the start is text for a browser. The Text node then holds a "<" and a letter, "!", "?"
                // or "/" after the probe.
                //
                // A browser drops text in content with a frameset, and in a template after a col element.
                // Content with a frameset, or with a template and a col element, gets no probe read.
                // There a read of DOMParser from the last safe place tests the match, as it tests
                // whether markup is open before the match.
                //
                // A probe in a CDATA section of an svg or a math element is text too, and so is the
                // start after it. A browser reads no markup there, so the second read does not show that
                // start. A start that begins with "<![" in such an element can start a section, and it
                // gets the read of DOMParser.
                //
                // A browser can split a long text into more than one Text node. Thus read_probes reads
                // the Text nodes that follow each other as one text.
                var any_shown = false, open_from = -1, TAG = /^<(?:\/?[a-z]|!doctype)/i, MARK = String.fromCharCode(0xE000);
                var RAW_TEXT = /^(?:script|style|textarea|title|xmp|iframe|noembed|noframes|plaintext)$/i, HTML = "html", FOREIGN = "foreign";
                var holds = Object.create(null), probes = [], probed = "", probed_to = 0, states = Object.create(null);
                var probe_places = Object.create(null), as_text = Object.create(null);
                // Adds a piece to the text with the probes. last_start and last_comment give the last
                // "<!", "<?" or "</" and the last "<!--" of that text. last_section and last_section_end
                // give its last "<![CDATA[" and its last "]]>". The search reads only the piece and the
                // eight characters before it.
                var seen = "", last_start = -1, last_comment = -1, last_section = -1, last_section_end = -1;
                var add = function(piece){
                    var text = seen + piece, base = probed.length - seen.length;
                    var start = Math.max(text.lastIndexOf("<!"), text.lastIndexOf("<?"), text.lastIndexOf("</")), comment = text.lastIndexOf("<!--");
                    var section = text.lastIndexOf("<![CDATA["), section_end = text.lastIndexOf("]]>");
                    if(start !== -1) last_start = base + start;
                    if(comment !== -1) last_comment = base + comment;
                    if(section !== -1) last_section = base + section;
                    if(section_end !== -1) last_section_end = base + section_end;
                    probed += piece;
                    seen = text.slice(-8);
                };
                copy.replace(markers.found, function(marker, letters, at){
                    var part = as_code_written(marker), tail = part.slice(part.lastIndexOf(">") + 1), start = tail.search(/<[!?\/a-z]/i);
                    var next = copy.substr(at + marker.length, 2).split(">")[0], rest = copy.substr(at + marker.length, 3);
                    var lone = start === -1 && tail.slice(-1) === "<" && /^[!?\/a-z]/i.test(next) && rest !== "!--";
                    var held = holds[at] = {part: part, next: next, shown: lone ? "<" : start === -1 ? null : tail.slice(start)};
                    if(held.shown === null) return marker;
                    add(as_code_written(copy.slice(probed_to, at)));
                    held.before = probed.length;
                    held.start = last_start;
                    held.comment = last_comment;
                    add(part.slice(0, part.length - held.shown.length));
                    held.in_section = last_section > last_section_end;
                    var sentinel = sentinels.marker_for(probes, at);
                    probe_places[sentinel] = at;
                    add(MARK + sentinel + held.shown);
                    probed_to = at + marker.length;
                    return marker;
                });
                if(probes.length) probed += as_code_written(copy.slice(probed_to));
                // Whether markup can be open before the part of a match, as the first test of open_markup
                // says it for the text before that part.
                var can_be_open_before = function(held){
                    if(held.start === -1) return false;
                    var close = probed.indexOf(">", held.start);
                    return close === -1 || close >= held.before || (held.comment !== -1 && !COMMENT_END.test(probed.slice(held.comment + 4, held.before)));
                };
                var text_probes = probes.length > 0 && !/<frameset/i.test(probed) && !(/<template/i.test(probed) && /<col/i.test(probed));
                var read_probes = function(node, element){
                    for(var child = node.firstChild, data = ""; child; child = child.nextSibling){
                        if(child.nodeType === 3 && element){
                            data += child.data;
                            if(child.nextSibling && child.nextSibling.nodeType === 3) continue;
                            if(data.indexOf(MARK) !== -1){
                                var state = element.namespaceURI !== HTML_ELEMENT ? FOREIGN : RAW_TEXT.test(element.nodeName) ? "" : HTML;
                                data.replace(sentinels.found, function(sentinel, letters, from){
                                    var place = probe_places[sentinel];
                                    if(place === undefined) return sentinel;
                                    states[place] = state;
                                    as_text[place] = /^<[!?\/a-z]/i.test(data.substr(from + sentinel.length, 2));
                                    return sentinel;
                                });
                            }
                            data = "";
                        }
                        if(child.nodeName === "TEMPLATE" && child.content) read_probes(child.content, child);
                        read_probes(child, child);
                    }
                };
                if(text_probes) read_probes(new DOMParser().parseFromString(probed, "text/html"), null);
                var with_starts = copy.replace(markers.found, function(marker, letters, at){
                    var held = holds[at], part = held.part, next = held.next, shown = held.shown;
                    var end = open_from !== -1 && copy.slice(open_from, at).indexOf(">") === -1 && part.indexOf(">") !== -1 ? ">" : "";
                    if(end || (open_from !== -1 && copy.slice(open_from, at).indexOf(">") !== -1)) open_from = -1;
                    if(shown === null) return end + marker;
                    // Markup that is open before the part gives the marker alone. So does a start where a
                    // browser reads no markup at the probe. Where it reads markup there, markup can be open
                    // before the part only when a ">" of the part ends it. Thus only such a part gets the
                    // read of DOMParser for that test. Without the probe read, each match gets it.
                    var state = states[at], show;
                    var open_test = !text_probes || (!!state && part.indexOf(">") !== -1);
                    if(!end && open_test && can_be_open_before(held) && open_markup(written_before(at), probe)) return marker;
                    var in_section = state === FOREIGN && /^<!\[/.test(shown + next), in_text = state === FOREIGN && held.in_section && as_text[at];
                    if(text_probes && !in_section) show = !!state && !in_text && !/^<!--/.test(shown + next) && shown + next !== "</";
                    else {
                        var text = written_before(at) + part + next, open = open_markup(text, probe);
                        show = open ? !open.comment : TAG.test(shown + next) && markup_read_after(text.slice(0, text.length - next.length - shown.length), probe);
                    }
                    if(!show) return end + marker;
                    held.show = any_shown = true;
                    open_from = at + marker.length;
                    return end + marker + shown;
                });
                var with_marker = function(text){ return text.search(markers.found) !== -1; };
                var texts = browser_comments(with_comment_ends(copy)).filter(with_marker);
                if(with_starts !== copy){
                    var shown_texts = browser_comments(with_comment_ends(with_starts)).filter(with_marker);
                    texts = shown_texts.concat(texts.filter(function(text){ return shown_texts.indexOf(text) === -1; }));
                }
                // The place in the copy of a place in the text after "from" as it was written, or -1 for a
                // place in a match or in the text of a protect comment.
                var next_marker = new RegExp(either.source, "g");
                // holder takes the place and the text of the marker that holds the place.
                var place_after = function(from, written_place, holder){
                    var longer = 0;
                    next_marker.lastIndex = from;
                    for(var marker = next_marker.exec(copy); marker; marker = next_marker.exec(copy)){
                        var start = marker.index - from + longer, length = as_code_written(marker[0]).length;
                        if(written_place < start) break;
                        if(written_place < start + length){
                            if(holder) holder.push(marker.index, marker[0]);
                            return -1;
                        }
                        longer += length - marker[0].length;
                    }
                    return from + written_place - longer;
                };
                // The markup that starts with the text "lead" and goes on in the copy from the place "from":
                // the place after its ">" and its text as it was written, or null. A tag ends at the first
                // ">" outside a quoted attribute value, and other markup at the first ">". A ">"
                // in the text of a protect comment gives null. Markup that nothing ends gives endless, with
                // the rest of the copy as its text. The search reads the copy in steps, so that each call does
                // not write the whole rest of the copy.
                var markup_extent = function(from, lead){
                    for(var step = 256, text = "", end = -1, all = false; end === -1 && !all; step *= 2){
                        var cut = from + step >= copy.length ? -1 : copy.indexOf(">", from + step);
                        all = cut === -1;
                        text = lead + as_code_written(all ? copy.slice(from) : copy.slice(from, cut + 1));
                        end = /^<\/?[a-z]/i.test(text) ? markup_end(text) : text.indexOf(">") + 1 || -1;
                    }
                    if(end === -1) return {endless: true, end: from, text: text};
                    var holder = [], last = place_after(from, end - 1 - lead.length, holder);
                    if(last !== -1) return {end: last + 1, text: text};
                    // A match can hold the ">" where a browser ends a tag, for example in <p data-x=<%= x %>>.
                    // The match is code of the page, so the tag goes on to its own ">": the first ">" of the
                    // copy, outside a quoted value. There each match is the letters of its marker. When
                    // a "<" outside a quoted value comes before that ">", the tag ends at the end of the match.
                    if(!holder.length || markers.at_start(holder[1]) === null) return null;
                    if(!/^<\/?[a-z]/i.test(text)) return null;
                    var after = holder[0] + holder[1].length, in_copy = lead + copy.slice(from, after + 4096);
                    var own = markup_end(in_copy), to = own === -1 ? after : from + own - lead.length;
                    for(var other = to > after ? copy.indexOf("<", after) : -1; other !== -1 && other < to; other = copy.indexOf("<", other + 1)){
                        if(!in_quoted_value(in_copy, lead.length + other - from)) to = after;
                    }
                    if(to < after) to = after;
                    return {end: to, text: lead + as_code_written(copy.slice(from, to))};
                };
                // A match can lie in markup whose start the content shows: a tag, a comment with no "<!--" or
                // the markup from "<?". The parser of the editor ends a tag at the comment of a match outside
                // a quoted attribute value, and it reads other such markup as text. Thus the rule for markup
                // that the editor does not read, below, also takes that markup. A match in a quoted attribute
                // value of a tag needs no part: protected_parts_kept gives it back.
                //
                // The search goes back from each match over the starts of markup in the copy, and takes the
                // first start whose markup holds the match. It reads at most eight starts and 4096 characters
                // for each match. DOMParser then says, with a probe of text before each start, where a browser
                // reads markup. Without that read, DOMParser reads the copy before each start.
                //
                // A browser reads no markup at a start that lies in other markup, for example in a tag that
                // nothing ends. The search then goes on before that start, at most three times. Markup that
                // nothing ends counts too, also with the match in a quoted attribute value: the editor reads
                // no such value, so it can read a tag there.
                var literal = [], starts_read = Object.create(null);
                // The first markup before the place "before" that holds the place "at" or that nothing ends,
                // or null. Markup that an earlier call gave gives null.
                var markup_around = function(at, before){
                    for(var start = copy.lastIndexOf("<", before), tries = 0; start !== -1 && tries < 8 && at - start < 4096; start = start > 0 ? copy.lastIndexOf("<", start - 1) : -1){
                        if(!/^<[!?\/A-Za-z]/.test(copy.substr(start, 2)) || copy.substr(start, 4) === "<!--") continue;
                        tries++;
                        // Markup with no quote and no match before its first ">" ends at that ">".
                        var close = copy.indexOf(">", start);
                        if(close !== -1 && close < at && !/["\x27]/.test(copy.slice(start, close)) && !either.test(copy.slice(start, close))) continue;
                        var read = starts_read[start] || (starts_read[start] = {extent: markup_extent(start, ""), listed: false});
                        if(!read.extent || (!read.extent.endless && read.extent.end <= at)) continue;
                        var in_tag = /^<\/?[a-z]/i.test(read.extent.text);
                        if(read.listed || (!read.extent.endless && in_tag && in_quoted_value(read.extent.text, as_code_written(copy.slice(start, at)).length))) return null;
                        read.listed = true;
                        return {start: start, end: read.extent.end, text: read.extent.text, from: start, lead: "", endless: !!read.extent.endless};
                    }
                    return null;
                };
                // tag_ends_given_back leaves the code of a match in a tag in the copy, up to the ">" where a
                // browser ends that tag, and an empty marker after it. The editor reads that code as attributes
                // of the tag, and drops them. Thus that tag is markup that the editor does not read too. As
                // above, the tag goes on to its own ">", or it ends after the code. code_tag gives that tag
                // for the marker: the search reads the copy with letters in the place of the code. The rest
                // of the match follows that marker, and is in the tag too.
                var code_tag = function(at, marker, length, rest){
                    for(var start = copy.lastIndexOf("<", Math.max(0, at - length - 1)), tries = 0; start !== -1 && tries < 8 && at - start < 4096; start = start > 0 ? copy.lastIndexOf("<", start - 1) : -1){
                        if(!/^<\/?[A-Za-z]/.test(copy.substr(start, 3))) continue;
                        tries++;
                        var read = starts_read[start] || (starts_read[start] = {extent: markup_extent(start, ""), listed: false});
                        if(!read.extent || read.extent.endless || read.extent.end !== at) continue;
                        if(read.listed) return null;
                        read.listed = true;
                        var after = at + marker.length + (rest && copy.substr(at + marker.length, rest.length) === rest ? rest.length : 0);
                        var masked = copy.slice(start, at - length) + new Array(length + 1).join("x") + copy.slice(at, after + 4096);
                        var own = markup_end(masked), to = own === -1 ? after : start + own;
                        for(var other = to > after ? copy.indexOf("<", after) : -1; other !== -1 && other < to; other = copy.indexOf("<", other + 1)){
                            if(!in_quoted_value(masked, other - start)) to = after;
                        }
                        if(to < after) to = after;
                        var read_as = copy.slice(start, at - length) + copy.slice(at, to) + (to === after ? ">" : "");
                        return {start: start, end: to, text: as_code_written(copy.slice(start, to)), from: start, lead: "", code: true, read_as: read_as, code_at: at - length, code_length: length};
                    }
                    return null;
                };
                var around = [];
                copy.replace(markers.found, function(marker, letters, at){
                    var held = given[marker];
                    var markup = held && held.code ? code_tag(at, marker, held.code, held.rest) : markup_around(at, at);
                    if(markup) around.push(markup);
                    return marker;
                });
                for(var walks = 0; around.length && walks < 4; walks++){
                    var literal_probes = [], literal_text = "", literal_to = 0, outer = [];
                    around.sort(function(a, b){ return a.start - b.start; });
                    tinymce.each(around, function(markup){
                        markup.probe = sentinels.marker_for(literal_probes, "");
                        literal_text += as_code_written(copy.slice(literal_to, markup.start)) + TEXT_PROBE + markup.probe;
                        literal_to = markup.start;
                    });
                    var literal_reads = probes_in_markup(literal_text + as_code_written(copy.slice(literal_to)), sentinels.found);
                    tinymce.each(around, function(markup){
                        if(literal_reads ? literal_reads[markup.probe] === true : markup_read_after(written_before(markup.start), probe)){
                            literal.push(markup);
                            return;
                        }
                        var other = markup.start > 0 ? markup_around(markup.start, markup.start - 1) : null;
                        if(other) outer.push(other);
                    });
                    around = outer;
                }
                // The parser of the editor reads a comment from each "<!--" that it reads to the next "-->".
                // A browser reads no comment at a "<!--" in a tag, for example in a tag whose "<" a match
                // holds. The comment of a match after that "<!--" then ends the comment of the editor, and the
                // match comes back as the text of a protect comment. comment_before_match says whether a
                // "<!--" outside a protected part comes before such a match, with no "-->" between them.
                var kept_at = function(place){
                    return (kept || []).some(function(part){ return part.start <= place && part.end > place; });
                };
                var comment_before_match = function(){
                    for(var start = copy.indexOf("<!--"), end = 0; start !== -1; start = copy.indexOf("<!--", end)){
                        var close = copy.indexOf("-->", start + 4);
                        end = close === -1 ? copy.length : close + 3;
                        var held = kept_at(start) ? -1 : copy.slice(start, end).search(markers.found);
                        if(held !== -1 && !kept_at(start + held)) return true;
                    }
                    return false;
                };
                if(!comment_before_match() && !texts.length && !whole.length && !ends.length && !any_shown && !literal.length && !any_given && !/<!---?>/.test(copy) && !COMMENT_START_IN_MARKUP.test(copy) && !COMMENT_START_AFTER_QUOTE.test(copy) && copy.indexOf("<!DOCTYPE") === -1) return;
                // The number of comments of each text in the content.
                var in_content = Object.create(null), found = [];
                tinymce.each(browser_comments(has_code ? as_code_written(copy) : e.content), function(text){ in_content[text] = (in_content[text] || 0) + 1; });
                tinymce.each(texts, function(text){
                    // A hidden comment can end the comment, as its "-->" does in the content. The
                    // text then ends with "<!--" and the marker of that comment, and the copy has
                    // only the marker. The protected part then ends with that hidden comment. In
                    // the content, the text of the comment does not have that "-->".
                    var ended = HIDDEN_END.exec(text), by_hidden = !!ended && ends_comment[ended[1]] === true;
                    var comment = comment_in(copy, by_hidden ? text.slice(0, ended.index) + ended[1] : text, by_hidden), data = as_read(as_written(text));
                    if(!comment) return;
                    comment.rest = "";
                    comment.comments = [[comment.start, comment.end]];
                    if(by_hidden) data = as_read(as_written(copy.slice(comment.start + 4, comment.end))).slice(0, -3);
                    // A browser drops a "-", a "--" or a "--!" at the end of a comment that nothing
                    // closes. A match can hold those characters, so the copy gives the text of that
                    // comment as it was written. The protected part gets the rest of the end: the
                    // rest of "-->", or ">" after "--!". Otherwise a browser reads the content after
                    // the comment in the editor as part of the comment.
                    if(comment.open){
                        var all = as_read(as_written(copy.slice(comment.start + 4, comment.end)));
                        var dropped = all.match(/(?:--!|--|-)?$/)[0];
                        data = all.slice(0, all.length - dropped.length);
                        comment.rest = {"": "-->", "-": "->", "--": ">", "--!": ">"}[dropped];
                    }
                    if(!in_content[data]) return;
                    // A comment that starts at the "<!--" of a match: the protected part starts with
                    // the match.
                    var head = heads[text.match(markers.found)[0]];
                    if(head && text.search(markers.found) === 0) comment.start -= head.length;
                    in_content[data]--;
                    found.push(comment);
                });
                tinymce.each(whole, function(marker){
                    var at = copy.indexOf(marker);
                    found.push({start: at, end: at + marker.length, rest: "", comments: [[at, at + marker.length, inner[marker]]]});
                });
                // The start in "before" of the comment with the text "text" that ends at the end of
                // "before", or -1. "before" is a part of the copy.
                var started = function(before, text){
                    for(var s = before.lastIndexOf("<!--"); s !== -1; s = s > 0 ? before.lastIndexOf("<!--", s - 1) : -1){
                        var read = as_read(as_written(before.slice(s + 4)));
                        if(read.length > text.length) break;
                        if(read === text) return s;
                    }
                    return -1;
                };
                // A comment can end before the rest of a match. The text of that comment gives its
                // start in the copy, and the protected part goes on to the end of the match.
                // The copy can have no such start. A match can hide the "<!--" of that comment. A
                // browser also reads a comment with no "<!--", for example from "<!x" to the next ">".
                // A protected part that starts in the rest of the match then starts at the end of the
                // comment. Otherwise the editor writes that end as text, for example ">" as "&gt;".
                //
                // After an end tag or a doctype, that part starts at the start of that markup. The
                // editor drops a doctype that it reads, with the text up to the next ">". Otherwise
                // that ">" is the end of the protected part, and the editor drops the part too.
                //
                // rest_ends gives the end of each such match, at the place of its rest in the copy.
                // rest_starts gives the start of that match there.
                //
                // The copy shows the text of such a match before its rest. The editor gets the whole
                // match as one comment, so it reads no markup in that text. Thus the rules below start
                // no protected part in that text, and a part that ends there goes on to the end of the
                // match. in_match_text says whether a place of the copy is in that text. match_end
                // gives the end of the match for a place in that text or at its end, else the place.
                var rest_ends = Object.create(null), rest_starts = Object.create(null);
                tinymce.each(ends, function(end){
                    var at = copy.indexOf(end.marker), to = at - end.length, stop = at + end.own;
                    rest_ends[at] = stop;
                    rest_starts[at] = to;
                    var start = end.text === null ? -1 : started(copy.slice(0, to), end.text);
                    if(start !== -1){
                        var head = heads[markers.at_start(copy.slice(start + 4))];
                        found.push({start: head ? start - head.length : start, end: stop, rest: "", comments: [[start, at]]});
                    } else {
                        tinymce.each(found, function(part){
                            if(part.start < at || part.start >= stop) return;
                            part.start = to - end.tag;
                            if(end.tag) part.comments.push([part.start, at]);
                        });
                    }
                });
                var in_match_text = function(place){
                    for(var rest in rest_starts) if(place >= rest_starts[rest] && place < Number(rest)) return true;
                    return false;
                };
                var match_end = function(place){
                    for(var rest in rest_starts) if(place > rest_starts[rest] && place <= Number(rest)) return rest_ends[rest];
                    return place;
                };
                // A match with a "<!--" that is code leaves a comment open for a browser, and the content
                // after it is text of that comment. Markup there that nothing ends needs no end.
                var in_browser_comment = function(place){
                    var open = has_code ? open_markup(as_written(copy.slice(0, place)), probe) : null;
                    return !!open && open.comment;
                };
                // The parser of the editor reads a doctype from "<!DOCTYPE" in capital letters to the
                // next ">", and drops it. The editor gets each match as a protect comment, so the ">" of
                // the first match ends that doctype, and the match is lost with it. A browser makes no
                // node of a doctype in the content, and it ends that doctype at the first ">" of the
                // content, also in a match or in the text of a protect comment. Thus a doctype with a
                // match is a protected part, from its start to that ">". When a match holds that ">",
                // the part goes on to the end of the match. A doctype that nothing ends goes on to the
                // end of the content, and the part gives it a ">".
                //
                // The editor reads that doctype where a browser reads markup. It also reads it in markup
                // that it reads as text: a comment with no "<!--", an end tag or a doctype. It reads
                // none in the text of a match.
                //
                // The place in the copy of a place in the text of written_before, or -1 for a place in a
                // match or in the text of a protect comment. With at_match, a place in a match gives the
                // place of that match.
                var each_marker = new RegExp(either.source, "g");
                var copy_place = function(place, written_place, at_match){
                    var from = safe_before(place), longer = 0;
                    each_marker.lastIndex = from;
                    for(var marker = each_marker.exec(copy); marker && marker.index < place; marker = each_marker.exec(copy)){
                        var start = marker.index - from + longer, length = as_code_written(marker[0]).length;
                        if(written_place < start) break;
                        if(written_place < start + length) return at_match && markers.at_start(marker[0]) !== null ? marker.index : -1;
                        longer += length - marker[0].length;
                    }
                    return from + written_place - longer;
                };
                var doctype_end = new RegExp(">|" + either.source, "g");
                copy.replace(/<!DOCTYPE/g, function(doctype, start){
                    if(in_match_text(start)) return doctype;
                    var end = -1, with_match = false;
                    doctype_end.lastIndex = start;
                    for(var ended = doctype_end.exec(copy); ended && end === -1; ended = doctype_end.exec(copy)){
                        with_match = with_match || markers.at_start(ended[0]) !== null;
                        if(as_code_written(ended[0]).indexOf(">") !== -1) end = ended.index + ended[0].length;
                    }
                    var stop = end === -1 ? copy.length : match_end(end);
                    if(!with_match && (end === -1 || stop === end)) return doctype;
                    var text_before = written_before(start), open_before = open_markup(text_before, probe);
                    if(open_before ? open_before.comment : !markup_read_after(text_before, probe) && open_tag(text_before, probe) === -1) return doctype;
                    found.push({start: start, end: stop, rest: end === -1 && !in_browser_comment(start) ? ">" : "", comments: [[start, end === -1 ? stop : end]]});
                    return doctype;
                });
                // The protected parts in the order of the copy. Two parts can hold the same text of the
                // copy, for example a comment and that comment with the match after its end. They
                // become one part.
                found.sort(function(a, b){ return a.start - b.start || a.end - b.end; });
                var content = "", at = 0, kept = [];
                tinymce.each(found, function(comment){
                    var last = kept[kept.length - 1];
                    if(!last || comment.start >= last.end){
                        kept.push(comment);
                        return;
                    }
                    last.comments = last.comments.concat(comment.comments);
                    if(comment.end > last.end){
                        last.end = comment.end;
                        last.rest = comment.rest;
                    }
                });
                // A browser ends "<!-->" and "<!--->" at once. The parser of the editor reads a
                // comment from there to the next "-->". The comment of a match or of a protected
                // part can give that "-->". Thus such an empty comment is a protected part when a
                // marker or a protected part follows it before the next end of a comment. It counts
                // only where a browser starts a comment.
                //
                // A browser can also read a "<!--" as text of other markup: a comment with no "<!--"
                // at its start, for example from "<!x", or a processing instruction. That markup ends
                // at the next ">". The parser of the editor starts a comment at that "<!--" too. Thus
                // the whole markup is a protected part, on the same condition. DOMParser says
                // whether such markup is open at the "<!--". The markup starts at the first "<!",
                // "<?" or "</" after the last ">" and the last protected part before that "<!--". A
                // match can hide a ">" there, and the part then starts too early. That does no harm:
                // the part comes back as it was written, and it holds no tag.
                //
                // A match can also hold the start of that markup, or the characters after its "<". The
                // copy then shows no start, and the content as it was written gives it. The part then
                // starts at that match, because the editor gets a match as one comment.
                //
                // A match can hold the ">" that ends the markup, and the copy then shows the match up
                // to that ">". The part goes on to the end of that match, as for a comment that ends
                // in a match. Otherwise the part cuts the match, and the editor gets its rest as text.
                // That ">" can be the ">" of a "-->". The editor gets the match as one comment, so
                // that "-->" in the match is not the next end of a comment.
                // A protected part can also start before that ">", for example at that match. The
                // markup then becomes the start of that part. Markup that nothing ends goes on to the
                // end of the content, and the part gives it a ">". Otherwise a browser reads the
                // content after it in the editor as part of that markup.
                //
                // That markup can also be an end tag or a doctype, which open_tag finds. A ">" in a
                // quoted attribute value does not end an end tag. Thus the markup ends at the first
                // ">" after which a browser reads markup again. An end tag that no ">" can end stays
                // as it is.
                //
                // The editor reads a processing instruction from "<?" and a name to the next "?>" or
                // "/>", and it starts no comment there. Such markup stays as it is: tag_ends_given_back
                // read that processing instruction, and left its end beside a marker.
                //
                // The editor reads a CDATA section from "<![CDATA[" to the next "]]>", and it starts no
                // comment there. Such markup stays as it is too: matches_protected_once keeps that
                // section as one part.
                //
                // The search reads a copy where a filler hides each protected part: its first
                // character shows the start of a part. It goes from the last "<!--" to the first,
                // because a "<!--" that becomes a part counts for the one before it.
                var hidden_parts = "", from = 0, PART = String.fromCharCode(1), FILLER = String.fromCharCode(2);
                tinymce.each(kept, function(part){
                    hidden_parts += copy.slice(from, part.start) + PART + new Array(part.end - part.start).join(FILLER);
                    from = part.end;
                });
                hidden_parts += copy.slice(from);
                var begun = [], follows = new RegExp(PART + "|" + either.source);
                var end_or_part = new RegExp("[>" + PART + FILLER + "]|" + hidden.found.source + "|" + markers.found.source, "g");
                hidden_parts.replace(/<!--(-?>)?/g, function(comment, ended, place){
                    begun.push([place, place + comment.length, !!ended]);
                    return comment;
                });
                for(var last = begun.length - 1; last >= 0; last--){
                    var place = begun[last][0], after_place = begun[last][1], empty = begun[last][2];
                    // The part of a later "<!--" can hold this one.
                    if(hidden_parts.substr(place, 4) !== "<!--") continue;
                    // The text where other markup can start.
                    var after_parts = Math.max(hidden_parts.lastIndexOf(PART, place), hidden_parts.lastIndexOf(FILLER, place)) + 1;
                    var gap = hidden_parts.slice(Math.max(after_parts, hidden_parts.lastIndexOf(">", place) + 1), place);
                    var markup = gap.search(/<[!?\/]/);
                    var after_it = hidden_parts.slice(after_place);
                    var next = after_it.search(follows), closed = after_it.search(/--!?>/);
                    var match_start = next === -1 ? undefined : rest_starts[after_place + next];
                    if(closed !== -1 && match_start !== undefined && after_place + closed >= match_start) closed = -1;
                    if(next === -1 || (closed !== -1 && closed < next)) continue;
                    var text_there = written_before(place);
                    if(markup === -1){
                        var written_end = text_there.lastIndexOf(">") + 1, written_start = text_there.slice(written_end).search(/<[!?\/]/);
                        var shown_start = written_start === -1 ? -1 : copy_place(place, written_end + written_start, true);
                        if(shown_start >= place - gap.length) markup = shown_start - (place - gap.length);
                    }
                    var open_there = markup === -1 && !empty ? null : open_markup(text_there + "<!--", probe);
                    var part_start = place, part_end = after_place;
                    var end_of_markup = after_place, part_rest = "";
                    // An end tag or a doctype can be open at the "<!--". A ">" in a quoted attribute value
                    // does not end an end tag, so that tag can start before the last ">". The copy must
                    // show the start of that markup, or a match must hold it.
                    //
                    // A match can also hold the "<" of a start tag. The editor then reads no tag there,
                    // and starts a comment at a "<!--" in that tag, as in an end tag. Thus that tag is a
                    // protected part too, from that match.
                    //
                    // A start tag that nothing ends gets a ">", as an end tag does. Otherwise the first
                    // closing tag that the editor adds ends it, and the next save adds that closing tag
                    // again.
                    //
                    // The tag gets that end only when the editor reads no tag there with it. For that, a
                    // match or a comment of the protect setting must lie outside each quoted attribute
                    // value. No other tag can start in the tag either. Otherwise the editor reads a tag at
                    // the next save, and can drop it with its matches. unread_tag tests that, with a ">"
                    // in the place of each match.
                    //
                    // A browser reads the content after the start tag of an element with raw text as text
                    // of that element, up to its end tag. Thus the part of such a tag goes on to that end
                    // tag. Without that end tag, the part goes on to the end of the content, and it gets
                    // the end tag there. The content of the page after it then stays out of that element.
                    // A tag that nothing ends gets its ">" before that end tag, when unread_tag allows it.
                    //
                    // A protected part can lie in that markup, for example a doctype of the editor. That
                    // part can hold the ">" that ends the markup. Otherwise the search for that ">" goes
                    // on after the part. The part of the markup takes the place of each such part.
                    var tag_number = open_there ? -1 : open_tag(text_there, probe);
                    var tag_at = tag_number === -1 ? -1 : copy_place(place, tag_starts(text_there)[tag_number], true);
                    var start_tag = false;
                    if(!open_there && tag_number === -1){
                        var tail_from = text_there.lastIndexOf(">") + 1, in_tail = text_there.slice(tail_from).search(/<[a-z]/i);
                        start_tag = in_tail !== -1 && copy_place(place, tail_from + in_tail) === -1 && markup_read_after(text_there.slice(0, tail_from + in_tail), probe);
                        if(start_tag) tag_at = copy_place(place, tail_from + in_tail, true);
                    }
                    var raw_text = start_tag ? RAW_TEXT_TAG.exec(text_there.slice(tail_from + in_tail)) : null;
                    var plain = start_tag && PLAINTEXT_TAG.test(text_there.slice(tail_from + in_tail));
                    var tag_named = start_tag && !raw_text && !plain ? /^<([A-Za-z][^\t\n\f\r \/>]*)(?=[\t\n\f\r \/])/.exec(text_there.slice(tail_from + in_tail)) : null;
                    var tag = tag_at !== -1 && !kept.some(function(part){ return part.start < tag_at && part.end > tag_at; });
                    var unread_tag = function(){
                        var holder = markers.at_start(copy.slice(tag_at)), held = as_code_written(holder), head = held.slice(held.lastIndexOf(">") + 1);
                        var other = false, rest = copy.slice(tag_at + holder.length).replace(markers.found, function(marker){
                            other = other || /<[a-z0-9:._-]*$/i.test(as_code_written(marker));
                            return ">";
                        });
                        if(other || /<[a-z]/i.test(rest)) return false;
                        return markup_end(head.slice(head.search(/<[a-z]/i)) + hidden.as_written(rest, protect_comments)) !== -1;
                    };
                    if(!tag && markup === -1 && !empty) continue;
                    var ends_tag = function(to, rest){ return !tag || markup_read_after(written_before(to) + rest, probe); };
                    if(tag || (open_there && !open_there.comment && markup !== -1)){
                        part_start = tag ? tag_at : place - gap.length + markup;
                        // The markup cannot start in the text of a match that the copy shows.
                        if(in_match_text(part_start)) continue;
                        // A match that holds the start of the markup is in the part from its own start.
                        if(rest_starts[part_start] !== undefined) part_start = rest_starts[part_start];
                        if(INSTRUCTION_OF_EDITOR.test(hidden_parts.slice(part_start)) || CDATA_OF_EDITOR.test(hidden_parts.slice(part_start))) continue;
                        // The ">" of an empty comment ends the markup.
                        empty = empty && ends_tag(after_place, "");
                        // A hidden comment that is a comment ends the markup too, as its "-->" does in
                        // the content.
                        var stop = -1, end_text = "";
                        end_or_part.lastIndex = 0;
                        for(var ended = empty ? null : end_or_part.exec(after_it); ended; ended = end_or_part.exec(after_it)){
                            var in_part = ended[0] === PART || ended[0] === FILLER;
                            if(in_part && tag){
                                var part_stop = after_place + ended.index + 1;
                                while(hidden_parts.charAt(part_stop) === FILLER) part_stop++;
                                end_or_part.lastIndex = part_stop - after_place;
                                if(!ends_tag(part_stop, "")) continue;
                                stop = part_stop - after_place;
                                break;
                            }
                            // A match can hold the ">" that ends the markup, with no part of it in the
                            // copy. The part then goes on to the end of that match.
                            if(markers.at_start(ended[0]) !== null){
                                var held = as_code_written(ended[0]), ends_in = false;
                                for(var k = held.indexOf(">"); k !== -1 && !ends_in; k = held.indexOf(">", k + 1)){
                                    ends_in = !tag || markup_read_after(written_before(after_place + ended.index) + held.slice(0, k + 1), probe);
                                }
                                if(!ends_in) continue;
                                stop = ended.index;
                                end_text = ended[0];
                                break;
                            }
                            if(!in_part && ended[0] !== ">" && with_comment_ends(ended[0]) === ended[0]) continue;
                            if(!in_part && !ends_tag(after_place + ended.index + ended[0].length, "")) continue;
                            stop = ended.index;
                            end_text = ended[0];
                            break;
                        }
                        // A quoted attribute value can be open at the end of a tag that nothing ends. The
                        // part then gives that tag the quote before the ">".
                        var last_rest = "", raw_rest = null;
                        if(!empty && stop === -1){
                            tinymce.each([">", "\">", "'>"], function(rest){
                                if(!last_rest && ends_tag(copy.length, rest)) last_rest = rest;
                            });
                            if(!last_rest && raw_text){
                                var end_tag = "</" + raw_text[1] + ">";
                                tinymce.each(["", ">", "\">", "'>"], function(rest){
                                    if(raw_rest === null && ends_tag(copy.length, rest + end_tag)) raw_rest = rest;
                                });
                                if(raw_rest !== null) last_rest = raw_rest + end_tag;
                            }
                            // No end ends a plaintext element: the part goes on to the end of the content.
                            if(!(plain && !last_rest) && (!last_rest || (raw_rest && !unread_tag()))) continue;
                        }
                        if(end_text === PART || end_text === FILLER){
                            var later_start = after_place + stop, later_part = null;
                            tinymce.each(kept, function(part){ if(part.start === later_start) later_part = part; });
                            if(later_part){
                                later_part.start = part_start;
                                later_part.comments.push([part_start, later_start]);
                                hidden_parts = hidden_parts.slice(0, part_start) + PART + new Array(later_start - part_start + 1).join(FILLER) + hidden_parts.slice(later_start + 1);
                            }
                            continue;
                        }
                        if(!empty) end_of_markup = stop === -1 ? copy.length : after_place + stop + end_text.length;
                        if(!empty && stop === -1 && !(start_tag && raw_rest === null && !unread_tag()) && !in_browser_comment(part_start)) part_rest = last_rest;
                        part_end = match_end(end_of_markup);
                    } else if(!(empty && open_there && open_there.comment && open_there.text === "") || in_match_text(place)) continue;
                    if(tag){
                        kept = kept.filter(function(part){
                            if(part.start < part_start || part.start >= part_end) return true;
                            part_end = Math.max(part_end, part.end);
                            return false;
                        });
                    }
                    // A part of markup that nothing ends, and that gets no end, is open.
                    kept.push({start: part_start, end: part_end, rest: part_rest, open: !empty && stop === -1 && part_rest === "", tag_name: tag && tag_named && stop !== -1 ? tag_named[1].toLowerCase() : "", comments: [[part_start, end_of_markup]]});
                    hidden_parts = hidden_parts.slice(0, part_start) + PART + new Array(part_end - part_start).join(FILLER) + hidden_parts.slice(part_end);
                }
                // A match can hold the start of markup that the editor does not read: a tag, a comment with no
                // "<!--" or the markup from "<?". The editor then reads the rest of that markup as text, and
                // writes its ">" as "&gt;". For this reason, that markup is a protected part, from that match
                // to its ">". A browser reads markup at that start: the second read shows it.
                // The editor still reads no element there, so it drops a later end tag of that tag.
                //
                // The part counts only when the editor reads that ">" as text. The parser of the editor reads
                // the copy with a sentinel after each such ">". There each marker and each protected part is a
                // comment of the protect setting, as the editor gets them. A ">" that ends a tag of the
                // content for the editor needs no part: the editor gives that content back as it was written.
                // The same applies to a ">" in the raw text of an element that the editor reads, and to a
                // ">" in the text of a match that the copy shows.
                //
                // A tag ends at the first ">" outside a quoted attribute value, and other markup at the first
                // ">". A ">" in a later match needs no part either: the editor gets that match as a comment.
                // The editor gets an element for a start tag of an element that its schema holds, unless
                // the element has raw text. DOMParser reads the tag with the markers, and gives the
                // attributes that hold no match: the element of the editor gets them, so that it shows as
                // the page shows it. element_for gives that element for the markup of a tag, or null.
                // The editor removes the space after a br element, so the tag of a br stays a protected part.
                var element_for = function(markup){
                    var named = /^<([A-Za-z][^\t\n\f\r \/>]*)/.exec(markup.text), name = named ? named[1].toLowerCase() : "";
                    if(!named || name === "br" || !editor.schema.getElementRule(name)) return null;
                    var read_tag = new DOMParser().parseFromString("<template>" + (markup.read_as || markup.lead + copy.slice(markup.from, markup.end)) + "</template>", "text/html").querySelector("template").content.firstElementChild;
                    if(!read_tag || read_tag.localName !== name) return null;
                    var element = {name: named[1], at: markup.at, from: markup.from, lead: markup.lead, attributes: "", short: !!editor.schema.getShortEndedElements()[name], code: markup.code ? [markup.code_at, markup.code_length] : null, matches: Object.create(null)};
                    for(var a = 0; a < read_tag.attributes.length; a++){
                        var attribute = read_tag.attributes[a];
                        if(!/^[A-Za-z][A-Za-z0-9_:.\-]*$/.test(attribute.name) || /^(?:on|data-mce-)/i.test(attribute.name) || either.test(attribute.name) || attribute.value.search(hidden.found) !== -1) continue;
                        // A match in the value is a comment of the protect setting there, as in the value of each
                        // other element. matches gives the matches of each such attribute as they were written.
                        var held = [], value = attribute.value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
                        element.attributes += " " + attribute.name + "=\"" + value.replace(markers.found, function(marker){
                            held.push(as_written(marker));
                            return "<!--mce:protected " + escape(as_written(marker)) + "-->";
                        }) + "\"";
                        if(held.length) element.matches[attribute.name.toLowerCase()] = held;
                    }
                    return element;
                };
                // Gives the markup of a start tag of an element with raw text the text and the end tag of that
                // element, as the rule for markup that the editor does not read says below. It gives false
                // when that markup can be no part.
                var raw_text_taken = function(markup){
                var raw_text = as_code_written(copy.slice(markup.end)), closing = new RegExp("</" + markup.raw + "[\\t\\n\\f\\r />]", "i").exec(raw_text);
                var closed = closing ? markup_end(raw_text.slice(closing.index)) : -1;
                var to = closed === -1 ? -1 : place_after(markup.end, closing.index + closed - 1);
                if(closing && (to === -1 || in_match_text(to))) return false;
                markup.rest = closing ? "" : "</" + markup.raw + ">";
                markup.end = closing ? to + 1 : copy.length;
                if(!markup_read_after(written_before(markup.end) + markup.rest, probe)) return false;
                if(kept.some(function(part){ return part.start < markup.start && part.end > markup.start; })) return false;
                kept = kept.filter(function(part){
                    if(part.start < markup.start || part.start >= markup.end) return true;
                    markup.end = Math.max(markup.end, part.end);
                    return false;
                });
                    return true;
                };
                var unread = [];
                copy.replace(markers.found, function(marker, letters, at){
                    var held = holds[at], extent = held && held.show && !in_match_text(at) ? markup_extent(at + marker.length, held.shown) : null;
                    if(extent) unread.push({start: rest_starts[at] !== undefined ? rest_starts[at] : at, end: extent.end, text: extent.text, at: at, from: at + marker.length, lead: held.shown, endless: !!extent.endless});
                    return marker;
                });
                tinymce.each(literal, function(markup){ if(!in_match_text(markup.start)) unread.push(markup); });
                unread = tinymce.grep(unread, function(markup){
                    var raw = RAW_TEXT_TAG.exec(markup.text);
                    markup.rest = "";
                    markup.raw = raw && raw[1];
                    markup.plain = PLAINTEXT_TAG.test(markup.text);
                    if(markup.endless){
                        markup.raw = null;
                        markup.plain = false;
                        return !kept.some(function(part){ return part.start <= markup.start && part.end > markup.start; });
                    }
                    return !in_match_text(markup.end - 1) && !kept.some(function(part){ return part.start < markup.end && part.end > markup.start; });
                });
                unread.sort(function(a, b){ return a.start - b.start; });
                if(unread.length){
                    var ends_list = [], pieces = [], view = "", read_to = 0, text_ends = Object.create(null);
                    tinymce.each(kept, function(part){ pieces.push([part.start, part.end, "<!--mce:protected-->"]); });
                    for(var rest in rest_starts) pieces.push([rest_starts[rest], Number(rest), ""]);
                    tinymce.each(unread, function(markup){
                        markup.sentinel = sentinels.marker_for(ends_list, "");
                        if(!markup.endless) pieces.push([markup.end, markup.end, markup.sentinel]);
                    });
                    pieces.sort(function(a, b){ return a[0] - b[0] || a[1] - b[1]; });
                    tinymce.each(pieces, function(piece){
                        if(piece[0] < read_to) return;
                        view += copy.slice(read_to, piece[0]) + piece[2];
                        read_to = piece[1];
                    });
                    view = (view + copy.slice(read_to)).replace(markers.found, function(marker){ return "<!--mce:protected " + marker + "-->"; });
                    var text_end = new RegExp(">(" + sentinels.found.source + ")", "g");
                    // The editor also changes the content when it drops the tag that holds that ">". The parser
                    // gives no callback for an end tag that no open element has, so the text after that tag
                    // follows a text. The editor also drops a start tag of an element that its schema does not
                    // hold. The text after such a tag starts with the sentinel.
                    //
                    // The parser can also end a tag at the comment of a match, outside a quoted attribute value.
                    // It then gives that comment as an attribute of the tag, and the editor drops the match with
                    // that attribute. in_read_tag gives those matches, and markup that holds one of them counts.
                    //
                    // A ">" in the raw text of an element that the editor reads does not count.
                    var before = "", in_read_tag = Object.create(null);
                    var other = function(){ before = "other"; };
                    new tinymce.html.SaxParser({
                        validate: false,
                        start: function(name, attributes){
                            for(var a = 0; a < attributes.length; a++){
                                (attributes[a].name + " " + (attributes[a].value || "")).replace(markers.found, function(marker){
                                    in_read_tag[marker] = true;
                                    return marker;
                                });
                            }
                            before = editor.schema.getElementRule(name.toLowerCase()) ? "start" : "dropped";
                        },
                        end: other,
                        comment: other,
                        cdata: other,
                        doctype: other,
                        pi: other,
                        text: function(value, raw){
                            var first = sentinels.at_start(value);
                            if(!raw) value.replace(text_end, function(found, sentinel){
                                text_ends[sentinel] = true;
                                return found;
                            });
                            if(!raw && first && (before === "text" || before === "dropped")) text_ends[first] = true;
                            before = "text";
                        }
                    }, editor.schema).parse(hidden.as_written(view, protect_comments));
                    tinymce.each(unread, function(markup){
                        copy.slice(markup.start, markup.endless ? copy.length : markup.end).replace(markers.found, function(marker){
                            if(in_read_tag[marker]) text_ends[markup.sentinel] = true;
                            return marker;
                        });
                    });
                    var unread_to = 0;
                    tinymce.each(unread, function(markup){
                        if(!(markup.code || text_ends[markup.sentinel]) || markup.start < unread_to) return;
                        // A browser reads the content after the start tag of an element with raw text as text of
                        // that element. Thus the part of such a tag goes on to the end tag of the element, or to
                        // the end of the content, where it gets that end tag. DOMParser says whether a browser
                        // reads markup again after that end. A match that holds a part of that end tag gives no
                        // part.
                        // A plaintext element has no end tag: all the content after its start tag is its text.
                        // Its part goes on to the end of the content, and has no end.
                        //
                        // A browser reads the content after the start of markup that nothing ends as that markup,
                        // to the end of the content. The editor reads tags there, and drops a match that it reads
                        // in such a tag. Then that markup is such a part too, from its start. Without such a
                        // match, the editor gives that content back as it was written.
                        if(markup.plain || markup.endless){
                            if(kept.some(function(part){ return part.start < markup.start && part.end > markup.start; })) return;
                            kept = kept.filter(function(part){ return part.start < markup.start; });
                            markup.end = copy.length;
                            markup.open = true;
                            markup.raw = null;
                        }
                        if(markup.raw && !raw_text_taken(markup)) return;
                        var named = !markup.raw && !markup.plain && !markup.endless && /^<([A-Za-z][^\t\n\f\r \/>]*)/.exec(markup.text), element = named ? element_for(markup) : null;
                        unread_to = markup.end;
                        kept.push({start: markup.start, end: markup.end, rest: markup.rest, open: !!markup.open, tag_name: named ? named[1].toLowerCase() : "", element: element, comments: [[markup.start, markup.end]]});
                    });
                }
                // For this reason, the parser of the editor reads the content as the editor gets it. There
                // each match is a comment of the protect setting, and each protected part is one such comment.
                // A comment whose text holds the start of the comment of a match is such a comment of the
                // editor. It becomes a protected part: from the first "<!--" after the last end of a comment,
                // to the "-->" after that match, or to the end of the match.
                var comment_kept = false;
                if(comment_before_match()){
                    var net_pieces = [], net_view = "", net_to = 0, broken = [];
                    tinymce.each(kept, function(part){ net_pieces.push([part.start, part.end, "<!--mce:protected-->"]); });
                    for(var net_rest in rest_starts) net_pieces.push([rest_starts[net_rest], Number(net_rest), ""]);
                    net_pieces.sort(function(a, b){ return a[0] - b[0] || a[1] - b[1]; });
                    tinymce.each(net_pieces, function(piece){
                        if(piece[0] < net_to) return;
                        net_view += copy.slice(net_to, piece[0]) + piece[2];
                        net_to = piece[1];
                    });
                    net_view = (net_view + copy.slice(net_to)).replace(markers.found, function(marker){ return "<!--mce:protected " + marker + "-->"; });
                    new tinymce.html.SaxParser({
                        validate: false,
                        comment: function(text){
                            var from = text.indexOf("<!--mce:protected "), held = from === -1 ? -1 : text.slice(from).search(markers.found);
                            if(held !== -1) broken.push(markers.at_start(text.slice(from + held)));
                        }
                    }, editor.schema).parse(hidden.as_written(net_view, protect_comments));
                    tinymce.each(broken, function(marker){
                        var at = marker ? copy.indexOf(marker) : -1;
                        if(at === -1 || kept_at(at) || in_match_text(at)) return;
                        // The last end of a comment before the match: a "-->", a protected part or another match.
                        var lower = copy.lastIndexOf("-->", at) === -1 ? 0 : copy.lastIndexOf("-->", at) + 3;
                        tinymce.each(kept, function(part){ if(part.end <= at) lower = Math.max(lower, part.end); });
                        next_marker.lastIndex = lower;
                        for(var other = next_marker.exec(copy); other && other.index < at; other = next_marker.exec(copy)) lower = other.index + other[0].length;
                        var start = copy.indexOf("<!--", lower), after = at + marker.length, closed = /--!?>/.exec(copy.slice(after));
                        var end = closed ? after + closed.index + closed[0].length : after;
                        if(start === -1 || start > at || in_match_text(start)) return;
                        if(kept.some(function(part){ return (part.start < start && part.end > start) || (part.start < end && part.end > end); })) return;
                        kept = kept.filter(function(part){ return part.end <= start || part.start >= end; });
                        kept.push({start: start, end: end, rest: "", open: false, tag_name: "", element: null, comments: [[start, end]]});
                        comment_kept = true;
                    });
                }
                kept.sort(function(a, b){ return a.start - b.start; });
                // A protected part writes the characters of its comments with encoded, and the text
                // of a match outside them with outside. comments gives the start and the end of each
                // comment in the copy. For a marker of whole, it also gives the comment in the text
                // of that marker.
                //
                // At an undo, the part of a marker can hold a hidden comment. The protected part writes
                // that comment as its match, as matches_protected_once does. Otherwise the read gives
                // back the comment, and the match is lost. A hidden comment in the copy itself stays
                // as it was written. The copy holds the text of each comment of the content. It also
                // holds the text of a match up to the end of a comment that ends in that match.
                var matched = hidden_matches(editor, hidden, hidden_copy, e.format === "raw");
                var match_written = function(text){ return hidden.as_written(text, protect_comments, matched); };
                var part_written = function(text){ return hidden.as_written(markers.as_written(text, parts, match_written), protect_comments); };
                // For each name, the end tags of the copy end the start tags of that name in their order, as
                // a browser ends them. end_tag gives each kept start tag the place of its end tag in the
                // copy, or null. A tag that is an element in the editor writes its end tag only when the
                // content has one, or when content follows the element in the editor.
                //
                // The editor reads no element at a start tag that stays a protected part, so it drops the end
                // tag of that element. Thus that end tag is a protected part too. end_tag_parts gives those
                // parts.
                var pair_end_tags = function(){
                    var tagged = Object.create(null);
                    tinymce.each(kept, function(part){
                        part.end_tag = null;
                        if(part.tag_name && !editor.schema.getShortEndedElements()[part.tag_name]) (tagged[part.tag_name] = tagged[part.tag_name] || []).push([part.end, 0, part]);
                    });
                    for(var tagged_name in tagged){
                        var tags = tagged[tagged_name], range = 0, opened = [];
                        var named_tag = new RegExp("<(/?)" + tagged_name.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&") + "(?=[\\t\\n\\f\\r />])[^<>]*>", "gi");
                        copy.replace(named_tag, function(found, slash, place){
                            tags.push([place, slash ? 2 : 1, found.length]);
                            return found;
                        });
                        tags.sort(function(a, b){ return a[0] - b[0] || a[1] - b[1]; });
                        for(var t = 0; t < tags.length; t++){
                            var tag_place = tags[t][0], kind = tags[t][1];
                            if(kind === 0){
                                opened.push(tags[t][2]);
                                continue;
                            }
                            while(range < kept.length && kept[range].end <= tag_place) range++;
                            if((range < kept.length && kept[range].start <= tag_place) || in_match_text(tag_place)) continue;
                            var ended = kind === 1 ? opened.push(null) && null : opened.pop();
                            if(ended) ended.end_tag = [tag_place, tag_place + tags[t][2]];
                        }
                    }
                };
                pair_end_tags();
                var end_tag_parts = function(){
                    var end_tags = [];
                    tinymce.each(kept, function(part){
                        if(part.end_tag && !part.element) end_tags.push({start: part.end_tag[0], end: part.end_tag[1], rest: "", comments: [part.end_tag.slice()]});
                    });
                    return end_tags;
                };
                // The start tag that the editor gets for each element of a kept tag. A match can hold the
                // start of that tag. The read then writes the text of the match before the tag with the tag:
                // the editor can put an element of its own between a comment and the element. An empty
                // comment of the protect setting follows the start tag, so that the editor does not remove
                // the element when it is empty.
                var place_element = function(part){
                    var tag = part.element;
                    if(!tag) return;
                    var holder = tag.at === undefined ? "" : part_written(copy.slice(tag.at, tag.from));
                    if(holder.slice(holder.length - tag.lead.length) !== tag.lead){
                        part.element = null;
                        return;
                    }
                    var head = tag.at === undefined ? "" : part_written(copy.slice(part.start, tag.at)) + holder.slice(0, holder.length - tag.lead.length);
                    // The tag with letters in the place of each match, of each hidden comment and of the code
                    // that tag_ends_given_back left in the copy. Each of them keeps its length.
                    var letters = function(length){ return new Array(length + 1).join("x"); }, in_tag = copy.slice(tag.from, part.end);
                    if(tag.code) in_tag = in_tag.slice(0, tag.code[0] - tag.from) + letters(tag.code[1]) + in_tag.slice(tag.code[0] - tag.from + tag.code[1]);
                    var masked = tag.lead + in_tag.replace(next_marker, function(marker){ return letters(part_written(marker).length); });
                    tag.id = tag_id(head + tag.lead + part_written(copy.slice(tag.from, part.end)), tag.name, !!part.end_tag, head.length, masked, tag.matches);
                    tag.placed = "<" + tag.name + " data-mce-kept-tag=\"" + tag.id + "\"" + tag.attributes + ">" + (tag.short ? "" : "<!--mce:protected -->");
                };
                tinymce.each(kept, place_element);
                var by_start = function(a, b){ return a.start - b.start; };
                // The editor drops an element in a place where its schema does not allow it, and it makes
                // more than one element of a tag where it repairs the content. The tag and its matches
                // would then be lost, or written more than one time. For this reason, the parser of the
                // editor and DOMParser read the content with those start tags, as the editor and the browser
                // do at a write. The serializer of the editor then reads the result, as it does at a read. A
                // tag that does not give exactly one element there stays a protected part. The check goes
                // again after such a tag, because the other elements can change with it.
                //
                // A match can end with the start of a start tag, and tag_ends_given_back gives that start back
                // to the editor. The editor then reads the tag, but it removes an empty element, and it drops
                // or moves an element in a place where its schema does not allow it. The start of the tag in
                // the match is then lost. The editor also writes a line break before the tag of some
                // elements, for example a paragraph, and that line break comes between the match and the tag.
                // For this reason, the check also reads each such tag with the attribute. A tag that gives
                // no element after the comment of its match, or that gets a line break, becomes a kept tag
                // too, with the match as the text before it. Such a tag of an element with raw text becomes
                // one part with the text and the end tag of that element.
                var given_tags = [], given_numbers = Object.create(null);
                var line_before = editor.settings.indent === false ? {} : tinymce.makeMap(editor.settings.indent_before || "");
                if(any_given) copy.replace(markers.found, function(marker, letters, at){
                    if(given[marker] !== true || !/^<[A-Za-z]/.test(copy.substr(at + marker.length, 2))) return marker;
                    given_numbers[marker] = given_tags.push({marker: marker, at: at}) - 1;
                    return marker;
                });
                var marker_and_tag = new RegExp("(" + markers.found.source + ")(<[A-Za-z][^\\t\\n\\f\\r />]*)", "g");
                var kept_given_tag = function(tag){
                    var from = tag.at + tag.marker.length, extent = markup_extent(from, ""), start = rest_starts[tag.at] !== undefined ? rest_starts[tag.at] : tag.at;
                    // A browser reads the content after the start of a tag that nothing ends as that tag. Such a
                    // tag is an open part with its match, to the end of the content.
                    if(extent && extent.endless){
                        if(in_match_text(tag.at) || kept.some(function(part){ return part.start <= start && part.end > start; })) return null;
                        kept = kept.filter(function(part){ return part.start < start; });
                        return {start: start, end: copy.length, rest: "", open: true, tag_name: "", element: null, comments: [[start, copy.length]]};
                    }
                    if(!extent || in_match_text(tag.at) || in_match_text(extent.end - 1) || PLAINTEXT_TAG.test(extent.text)) return null;
                    if(kept.some(function(part){ return part.start < extent.end && part.end > start; })) return null;
                    var markup = {start: start, end: extent.end, text: extent.text, at: tag.at, from: from, lead: "", rest: ""}, named = /^<([A-Za-z][^\t\n\f\r \/>]*)/.exec(extent.text);
                    var raw = RAW_TEXT_TAG.exec(extent.text);
                    if(raw){
                        markup.raw = raw[1];
                        if(!raw_text_taken(markup)) return null;
                        return {start: start, end: markup.end, rest: markup.rest, open: false, tag_name: "", element: null, comments: [[start, markup.end]]};
                    }
                    return {start: start, end: extent.end, rest: "", open: false, tag_name: named ? named[1].toLowerCase() : "", element: element_for(markup), comments: [[start, extent.end]]};
                };
                var last_checked = [], last_read = null;
                for(var checks = 0, changed = true; changed && checks < 5 && (given_tags.length || kept.some(function(part){ return part.element; })); checks++){
                    var with_elements = "", elements_to = 0, in_editor = Object.create(null), checked = kept.concat(end_tag_parts()).sort(by_start);
                    tinymce.each(checked, function(part, number){
                        var placed = part.element ? part.element.placed.replace("data-mce-kept-tag=\"" + part.element.id + "\"", "data-mce-kept-tag=\"" + number + "\"") : "<!--mce:protected-->";
                        with_elements += copy.slice(elements_to, part.start) + placed;
                        elements_to = part.end;
                    });
                    with_elements = (with_elements + copy.slice(elements_to)).replace(marker_and_tag, function(found, marker, letters, tag){
                        return given_numbers[marker] === undefined ? found : marker + tag + " data-mce-kept-tag=\"g" + given_numbers[marker] + "\"";
                    }).replace(markers.found, function(marker){ return "<!--mce:protected " + marker + "-->"; });
                    var parsed = editor.parser.parse(hidden.as_written(with_elements, protect_comments), {isRootContent: true, insert: true});
                    var as_set = new DOMParser().parseFromString("<body>" + new tinymce.html.Serializer({}, editor.schema).serialize(parsed), "text/html");
                    tags_read = in_editor;
                    try {
                        editor.serializer.serialize(as_set.body, {format: "html", getInner: true, no_events: true, plain_read: true});
                    } finally {
                        tags_read = null;
                    }
                    last_checked = checked;
                    last_read = in_editor;
                    changed = false;
                    tinymce.each(checked, function(part, number){
                        if(!part.element || in_editor[number] === 1) return;
                        part.element = null;
                        changed = true;
                    });
                    var more_kept = [];
                    given_tags = tinymce.grep(given_tags, function(tag){
                        var value = "g" + given_numbers[tag.marker];
                        var read = in_editor["tag " + value];
                        if(read && !line_before[read.name] && (in_editor["prev " + value] || "").indexOf(tag.marker) !== -1) return true;
                        var part = kept_given_tag(tag);
                        delete given_numbers[tag.marker];
                        if(part) more_kept.push(part);
                        return false;
                    });
                    if(more_kept.length){
                        kept = kept.concat(more_kept).sort(by_start);
                        pair_end_tags();
                        tinymce.each(kept, place_element);
                        changed = true;
                    }
                }
                // The last check gives the name and the attributes of each element as a read gives them.
                tinymce.each(last_checked, function(part, number){
                    if(part.element && last_read["tag " + number]) kept_tags[part.element.id].read = last_read["tag " + number];
                });
                kept = kept.concat(end_tag_parts()).sort(by_start);
                tinymce.each(kept, function(part){
                    if(part.element){
                        content += copy.slice(at, part.start) + part.element.placed;
                        at = part.end;
                        return;
                    }
                    var written = "", from = part.start;
                    part.comments.sort(function(a, b){ return a[0] - b[0] || a[1] - b[1]; });
                    tinymce.each(part.comments, function(comment){
                        if(comment[1] <= from) return;
                        var start = Math.max(comment[0], from), within = comment[2], text = within && markers.as_written(copy.slice(start, comment[1]), parts);
                        written += outside(part_written(copy.slice(from, start)));
                        written += within ? outside(match_written(text.slice(0, within[0]))) + encoded(match_written(text.slice(within[0], within[1]))) + outside(match_written(text.slice(within[1]))) : encoded(part_written(copy.slice(start, comment[1])));
                        from = comment[1];
                    });
                    written += outside(part_written(copy.slice(from, part.end))) + encoded(part.rest);
                    kept_parts.push("<!--mce:protected " + written + "-->");
                    if(part.open){
                        var open_text = as_written(copy.slice(part.start, part.end));
                        if(open_texts.indexOf(open_text) === -1) open_texts.push(open_text);
                        if(open_texts.length > 16) open_texts.shift();
                    }
                    content += copy.slice(at, part.start) + kept_parts[kept_parts.length - 1];
                    at = part.end;
                });
                e.content = as_written(content + copy.slice(at));
                return any_shown || any_given || comment_kept || literal.length > 0 || kept.some(function(part){ return part.element || part.tag_name || part.open || part.rest; });
            };
            // The editor repairs content that is not well formed, and a read writes each kept tag as it
            // was written. The next write can then read other content: for example, the editor gives an
            // end tag to an element that had none. For this reason, a read goes through the next write
            // and the next read before it gives its result. It gives the first content that such a round
            // gives back as it is, after at most three rounds. Without such content, it gives the
            // content of the editor.
            //
            // Only content with markup that the editor and a browser read in different ways needs a round.
            // A match holds the start of that markup or lies in it, or the content has a kept tag, a tag
            // that tag_ends_given_back gave back, or a part that is open or that gets an end. kept_written
            // says whether a write found such markup. A comment with a match needs no round.
            //
            // A round triggers the events of a write and of a read with the settle property. It reads
            // the content into a document that is not the document of the editor, as the editor does
            // at a write. The SettleSetContent event gives that document to the listeners that change the
            // document after a write. unsettled says whether the last write needs a round. settled_from
            // and settled_to give the last content of the editor and its result, so that a read with no
            // change of the editor runs no round.
            var unsettled = false, settling = false, settled_from = null, settled_to = null;
            editor.on("BeforeSetContent", function(e){
                var kept_some = kept_written(e) === true;
                if(e.settle || e.format === "raw" || typeof e.content !== "string") return;
                unsettled = e.selection ? unsettled || kept_some : kept_some;
            });
            var next_read = function(content){
                var set = editor.fire("BeforeSetContent", {content: content, format: "html", set: true, settle: true});
                if(typeof set.content !== "string") return content;
                if(set.content.length === 0 || /^\s+$/.test(set.content)) return "";
                var body = editor.getDoc().implementation.createHTMLDocument("").body;
                var parsed = editor.parser.parse(set.content, {isRootContent: true, insert: true});
                set.content = tinymce.trim(new tinymce.html.Serializer({validate: editor.validate}, editor.schema).serialize(parsed));
                body.innerHTML = set.content;
                editor.fire("SettleSetContent", {content: set.content, body: body});
                var get = {format: "html", get: true, getInner: true, settle: true, settle_body: body};
                // The editor gives no content for one empty block.
                var block = editor.getParam("force_p_newlines", false) ? "p" : editor.getParam("forced_root_block", "p") || "";
                var empty = new RegExp("^(<" + block + "[^>]*>(&nbsp;|&#160;|\\s|\xA0|<br \\/>|)<\\/" + block + ">[\r\n]*|<br \\/>[\r\n]*)$");
                get.content = tinymce.trim(editor.serializer.serialize(body, get).replace(empty, ""));
                return editor.fire("GetContent", get).content;
            };
            // The matches and the number of protect comments of a content. A round can lose a match, where
            // the editor reads the content of the first read in another way. The read then gives the
            // content of the editor, so that it loses no match that the editor still has.
            var matches_in = function(content){
                var comments = [], matches = [];
                markers.marked(hidden.marked(content, [PROTECTED_COMMENT], comments), patterns, matches, [hidden], true);
                return comments.length + " " + matches.sort().join(String.fromCharCode(1));
            };
            editor.on("init", function(){
                editor.on("GetContent", function(e){
                    if(settling || !unsettled || e.settle || e.selection || e.format !== "html" || typeof e.content !== "string" || editor.settings.encoding === "xml") return;
                    if(e.content !== settled_from){
                        var content = e.content, stable = false;
                        settling = true;
                        try {
                            for(var round = 0; round < 3 && !stable; round++){
                                var next = next_read(content);
                                stable = next === content;
                                content = next;
                            }
                        } finally {
                            settling = false;
                        }
                        settled_from = e.content;
                        settled_to = stable && typeof content === "string" && matches_in(content) === matches_in(e.content) ? content : e.content;
                    }
                    e.content = settled_to;
                });
            });
        }

        // The page break separator is the pagebreak_separator setting ("<!-- pagebreak -->" by
        // default), in each letter case. Before the editor reads content, its page break plugin
        // replaces each separator with the markup of a placeholder image. The plugin works on the
        // content as a string. Thus it also replaces a separator where no image can be: in a comment,
        // in an attribute value and in raw text. There the markup stays text, and in an attribute
        // value its quotes end the value. Raw text is the text of a script, a text area or a similar
        // element.
        // For this reason, the listener replaces each separator with a token before the plugin runs:
        // the editor gets the hooks before it loads its plugins. After the write, a token in other
        // text becomes the placeholder image. Each other token becomes the separator as it was
        // written. In a comment that the protect setting makes, the separator is also escaped.
        // PAGE_BREAK is the markup that the plugin writes (TinyMCE 4.7.4 to 4.9).
        // Limit: the token hides the "<!--" and "-->" of a separator from script_end. Thus a
        // separator in a comment in the text of a script does not end that comment for the editor.
        // With a script tag in that comment, before or after the separator, the editor ends the
        // script later than a browser. The read gives back the reading of a browser, and the next
        // load shows it.
        var PAGE_BREAK = '<img src="' + tinymce.Env.transparentSrc + '" class="mce-pagebreak" data-mce-resize="false" data-mce-placeholder />';
        var page_break_separators_kept = function(editor){
            // A token is the prefix of the editor and the number of its spelling. Each spelling keeps
            // its number while the editor exists, because a SetContent can find the tokens of an
            // earlier write.
            var prefix = "mcepagebreak" + Math.random().toString(36).slice(2) + "n", spellings = [], numbers = Object.create(null);
            var tokens = new RegExp(prefix + "(\\d+)x", "g");
            var as_written = function(text, encode){
                return text.replace(tokens, function(token, n){ return encode ? encode(spellings[n]) : spellings[n]; });
            };
            // In raw text and in an attribute value, the comment of the protect setting is text. The
            // separator is escaped in that comment too, so that protected_parts_kept finds its end.
            // In the markup of the content of a media element, the comment in an attribute value has
            // "&lt;" and "&gt;". An editor without the protect setting makes no such comment, so there
            // the text keeps each separator as it was written.
            var as_written_in_text = function(text){
                if(!editor.settings.protect) return as_written(text);
                return as_written(text.replace(PROTECTED_EITHER, function(comment){ return as_written(comment, escape); }));
            };
            editor.on("BeforeSetContent", function(e){
                if(!editor.plugins.pagebreak || typeof e.content !== "string") return;
                var separator = editor.getParam("pagebreak_separator", "<!-- pagebreak -->");
                var found = new RegExp(separator.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&"), "gi");
                e.content = e.content.replace(found, function(spelling){
                    if(!(spelling in numbers)) numbers[spelling] = spellings.push(spelling) - 1;
                    return prefix + numbers[spelling] + "x";
                });
            });
            // A plugin can keep a part of the content out of the document, for example the head that
            // the fullpage plugin adds to each read. This listener changes each token of a read back
            // to its separator. It is added at PreInit, so that it runs after the listeners of the
            // plugins.
            // Limit: the Document properties dialog of the fullpage plugin shows the tokens of that
            // head. The text editors of Camaleon do not load the fullpage plugin.
            editor.on("PreInit", function(){
                editor.on("GetContent", function(e){
                    if(spellings.length && typeof e.content === "string") e.content = as_written(e.content);
                });
            });
            var tokens_written = function(body){
                if(!spellings.length) return;
                var raw_text = editor.schema.getSpecialElements(), roots = [body], images = [], node, i;
                // The content of a template element is not in the tree of the document. For this
                // reason, the walk also goes through the content of each template that it finds.
                for(var r = 0; r < roots.length; r++){
                    // elements, texts and comments
                    var walker = roots[r].ownerDocument.createTreeWalker(roots[r], 1 | 4 | 128, null, false);
                    while((node = walker.nextNode())){
                        if(node.nodeType === 1){
                            if(node.nodeName === "TEMPLATE" && node.content) roots.push(node.content);
                            // The value is set on the attribute itself: setAttribute() of an older
                            // browser refuses some names that the parser keeps (for example "1x").
                            // The media plugin keeps the markup of the content of a media element in
                            // data-mce-html, escaped. The walk changes the tokens of that markup, and
                            // then escapes it again.
                            for(i = 0; i < node.attributes.length; i++){
                                var attribute = node.attributes[i];
                                if(attribute.value.indexOf(prefix) === -1) continue;
                                attribute.value = attribute.name === "data-mce-html" ?
                                    escape(as_written_in_text(unescape(attribute.value))) : as_written_in_text(attribute.value);
                            }
                        }
                        else if(node.data.indexOf(prefix) === -1) continue;
                        // The protect setting keeps a part of the content as an escaped comment.
                        // The separator is escaped there too, so that no "-->" ends the comment.
                        else if(node.nodeType === 8 && node.data.indexOf("mce:protected ") === 0)
                            node.data = as_written(node.data, escape);
                        else if(node.nodeType === 8 || raw_text.hasOwnProperty(node.parentNode.nodeName.toLowerCase()))
                            node.data = as_written_in_text(node.data);
                        else images.push(node);
                    }
                }
                if(!images.length) return;
                // The image as the editor makes it from the markup of the plugin.
                var image = new tinymce.html.Serializer({validate: editor.settings.validate}, editor.schema)
                    .serialize(editor.parser.parse(PAGE_BREAK, {forced_root_block: false, isRootContent: true}));
                for(i = 0; i < images.length; i++){
                    // Each token is split off from its text, and an image takes its place. The split
                    // keeps a caret in the text where it was. An empty text goes out.
                    var text = images[i], at, token;
                    while((at = text.data.search(tokens)) !== -1){
                        token = text.splitText(at);
                        if(!text.data) text.parentNode.removeChild(text);
                        text = token.splitText(token.data.match(tokens)[0].length);
                        token.parentNode.insertBefore(editor.dom.createFragment(image), token);
                        token.parentNode.removeChild(token);
                    }
                    if(!text.data) text.parentNode.removeChild(text);
                }
            };
            // SettleSetContent gives the document of a round of protected_comments_kept.
            editor.on("SetContent", function(){ tokens_written(editor.getBody()); });
            editor.on("SettleSetContent", function(e){ tokens_written(e.body); });
        }

        // An undo level holds the markup of the editor's document, not a read of its content. When
        // the editor writes a level back, it reads the content of a script as text, and the markup
        // of the marks becomes part of the script text. For this reason, the listener removes the
        // marks from the scripts of the document before the editor stores a level. A browser does
        // not show a script, so the author sees no change.
        // The editor makes the level before BeforeAddUndo, from the document with the marks. The
        // listener asks the editor for a second level, stops it before the editor stores it, and
        // copies its content into the first level. The caller of add() and the listeners after this
        // one then see one level, as when no script has marks. A listener that was added before
        // this one sees both levels.
        var undo_levels_without_marks = function(editor){
            var clean_level = null;
            editor.on("BeforeAddUndo", function(e){
                if(clean_level){
                    clean_level.found = e.level;
                    e.preventDefault();
                    e.stopImmediatePropagation();
                    return;
                }
                if(e.isDefaultPrevented()) return;
                var marks = editor.getBody().querySelectorAll("script *");
                if(!marks.length) return;
                editor.dom.remove(marks, true);
                clean_level = {};
                try { editor.undoManager.add(); } finally {
                    if(clean_level.found) tinymce.util.Tools.extend(e.level, clean_level.found);
                    clean_level = null;
                }
            });
        }

        // A processing instruction at the root of the content gets two repairs, in each text editor.
        //
        // An undo level holds the markup of each node at the root of the document. The editor writes
        // an element, a text and a comment there, and leaves out each other node. A browser can make
        // a node of a processing instruction, and an undo then loses that node. For this reason, the
        // level of a document with such a node also keeps the raw content of the editor, which holds
        // each node. The editor writes a level back as a raw write of its content. The first
        // listener of that write gives it the raw content of the level.
        //
        // The content of the level stays as the editor made it. The editor compares that content
        // with a level that it makes from the document, for example at the first key. With the
        // processing instruction in that content, a key that changes nothing counts as a change.
        // The editor makes a level in fragments for a document with a frame, and writes it back
        // node by node. Such a level becomes a level with content, which gets a raw write.
        //
        // Two levels can have the same content, and only one of them a processing instruction.
        // Thus the listener does not search the levels for the content of a write. Each level tells
        // the listener when the editor reads its content. The editor reads that content right
        // before it writes the level back, and also when it compares two levels. Only the write
        // follows its read in the same task, so the listener keeps the level only for that task.
        //
        // The editor writes a line break after each processing instruction. At the next read, its
        // parser keeps that line break as a space when no block comes after it, for example before
        // a comment. It puts the space in a paragraph of its own, and then removes the space. The
        // save thus adds an empty paragraph that nobody wrote. The parser gives that text to the
        // filter with no characters, and the filter removes its paragraph. A paragraph of the
        // content has no such text, and stays.
        //
        // The editor adds a "br" to that empty paragraph, before or after the filter gets the text.
        // It makes the same paragraph of white space and a "<br>" of the content, and that paragraph
        // is content. The parser gives the filter each "br" of the content, but not the "br" that
        // the editor adds. The filter gets the texts and those "br" elements in two calls, in an
        // order that the content decides. Thus the filter puts a paragraph back when the "br" of
        // that paragraph comes in the later call.
        var root_instructions_kept = function(editor){
            // The level whose content the editor read last.
            var read = null;
            editor.on("BeforeAddUndo", function(e){
                if(e.isDefaultPrevented()) return;
                var nodes = editor.getBody().childNodes, found = false, level = e.level, content;
                for(var i = 0; i < nodes.length && !found; i++) found = nodes[i].nodeType === 7;
                if(found && level.type === "fragmented") tinymce.util.Tools.extend(level, {type: "complete", fragments: null, content: level.fragments.join("")});
                content = level.content;
                Object.defineProperty(level, "content", {
                    configurable: true,
                    enumerable: true,
                    get: function(){
                        read = level;
                        Promise.resolve().then(function(){ if(read === level) read = null; });
                        return content;
                    },
                    set: function(value){ content = value; }
                });
                level.with_instructions = found ? editor.getContent({format: "raw", no_events: true}) : null;
            });
            editor.on("BeforeSetContent", function(e){
                var level = read, written = level && level.with_instructions && e.format === "raw" && level.content === e.content;
                read = null;
                if(written) e.content = level.with_instructions;
            }, true);
            editor.on("PreInit", function(){
                // args is the same object in each call of one read. content_breaks gives each "br" of
                // the content, and removed gives each paragraph with a "br" that the filter removed.
                editor.parser.addNodeFilter("#text,br", function(nodes, name, args){
                    if(name === "br"){
                        args.content_breaks = nodes;
                        tinymce.each(args.removed, function(paragraph){
                            if(nodes.indexOf(paragraph.br) !== -1) paragraph.after.parent.insert(paragraph.block, paragraph.after);
                        });
                        return;
                    }
                    for(var i = 0; i < nodes.length; i++){
                        var text = nodes[i], block = text.parent, br = text.next;
                        if(text.value !== "" || !block || !block.prev || block.prev.type !== 7) continue;
                        if(block.firstChild !== text || (br && (br.name !== "br" || br.next))) continue;
                        if(br && args.content_breaks && args.content_breaks.indexOf(br) !== -1) continue;
                        if(br) (args.removed = args.removed || []).push({block: block, br: br, after: block.prev});
                        block.remove();
                    }
                });
            });
        }

        // TinyMCE writes the text of a processing instruction encoded, at each write and at each read.
        // It does not decode that text. Thus "<?x a < b ?>" comes back as "<?x a &amp;lt; b ?>", and
        // each save encodes it one more time. For this reason, before each read, a sentinel goes into
        // the copy of each processing instruction whose text the editor would change. After the read,
        // the text after a sentinel is decoded two times: for the write and for the read.
        var instructions_as_written = function(editor){
            var sentinel = "mceinstruction" + Math.random().toString(36).slice(2).replace(/[^a-z]/g, "") + "x";
            var marked = new RegExp("(<\\?[^\\s\\/<>]+ )" + sentinel + "([\\w\\W]*?\\?>)", "g");
            read_step(editor, function(root){
                if(!root || !root.ownerDocument) return;
                var roots = [root], node;
                // The content of a template element is not in the tree of the document.
                for(var r = 0; r < roots.length; r++){
                    // elements and processing instructions
                    var walker = roots[r].ownerDocument.createTreeWalker(roots[r], 1 | 64, null, false);
                    while((node = walker.nextNode())){
                        if(node.nodeType === 1){
                            if(node.nodeName === "TEMPLATE" && node.content) roots.push(node.content);
                        }
                        else if(/[^\t\n\r\x20-\x7e]|&/.test(node.data)) node.data = sentinel + node.data;
                    }
                }
            }, function(content){
                if(content.indexOf(sentinel) === -1) return content;
                var decode = tinymce.html.Entities.decode;
                return content.replace(marked, function(found, start, text){ return start + decode(decode(text)); });
            });
        }

        // The field has a third writer. Before the page unloads, each text editor writes its raw
        // content into its field: the markup of the editor, with each script under the type that
        // the editor gives it. If the author cancels the unload at the unsaved-changes prompt, the
        // fields keep that markup. At the next grid change or switch of editors, a post in more
        // than one language composes its content from its fields. The other languages are then
        // stored as raw content.
        // TinyMCE triggers no GetContent for that write, but it triggers RawSaveContent before each
        // raw save. The listener replaces the raw content with the content that the other saves
        // write (the export of a visible grid, see gridEditor). An editor that TinyMCE hid, so that
        // the author can edit its field, writes nothing. An editor with the unload write disabled
        // also writes nothing.
        var content_at_unload = function(editor){
            editor.on("RawSaveContent", function(e){ e.content = editor.getContent({save: true}); });
        }

        // The page can set up a text editor for a field that has its grid editor. The grid editor
        // then takes that text editor (see take_text_editor). The hook tells each grid editor at
        // "init", when the new text editor has its panel and its content. Each grid editor decides
        // if it takes the new text editor. A grid editor outside the page takes no text editor: the
        // author cannot see that grid editor. For the new text editor, the field then has no grid
        // editor (see built_grid_of).
        var grid_takes_text_editor = function(editor){
            editor.on("init", function(){
                $(".panel_grid_editor").each(function(){
                    $(this).triggerHandler("text_editor_made_again", [editor]);
                });
            });
        }

        // Each text editor of the page gets the fifteen hooks when TinyMCE adds it, before it reads its
        // settings. The hooks of core do not reach each editor. The settings hook runs when core
        // makes its settings, and the editor hooks run from the setup of those settings. A page can
        // add its own lists to the settings of core, pass its own setup, or set up an editor
        // without those settings.
        tinymce.on("AddEditor", function(added){
            keep_scripts(added.editor);
            paste_without_scripts(added.editor);
            script_takes_no_paragraph(added.editor);
            script_ends_as_in_a_browser(added.editor);
            script_text_alone(added.editor);
            matches_protected_once(added.editor);
            protected_comments_kept(added.editor);
            protected_parts_kept(added.editor);
            page_break_separators_kept(added.editor);
            undo_levels_without_marks(added.editor);
            root_instructions_kept(added.editor);
            instructions_as_written(added.editor);
            steps_at_each_read(added.editor);
            content_at_unload(added.editor);
            grid_takes_text_editor(added.editor);
        });

        // grid editor button
        var grid_editor_button = function(editor){
            editor.addButton('grid_editor', {
                text: 'Grid Editor',
                icon: false,
                onclick: function(){
                    if(!confirm(I18n("grid_editor.switch_editor", "Are you sure to change the editor?"))) return false;
                    // The first grid of a field is built from the field. The field holds the last
                    // write of the text editor (at a focus loss or with a draft). For this reason,
                    // the text editor writes the field first. A listener can throw an error at that
                    // write, or at the read when a grid shows again. The author then gets the same
                    // message as when the grid cannot be built. If the grid editor is already
                    // visible when the error comes (a field listener, at the field write), it stays
                    // visible and no message shows.
                    try {
                        field_follows(editor, $(editor.targetElm));
                        $(editor.targetElm).gridEditor(editor);
                    } catch(error) {
                        if(window.console) console.error(error);
                        var grid = built_grid_of(editor.targetElm);
                        if(!grid.length || grid_hidden(grid)) editor_failed();
                    }
                }
            });
        }
        tinymce_global_settings["setups"].push(grid_editor_button);
    }
});