//! Minimal HTML/XML tokenizer shared by the chapter and EPUB importers.
//! It mirrors Python's `html.parser` events (`start`/`end`/`text`) so the ported
//! parser states stay a line-by-line translation of the original.

pub trait Sink {
    fn start(&mut self, _name: &str, _attrs: &[(String, String)], _self_closing: bool) {}
    fn end(&mut self, _name: &str) {}
    fn text(&mut self, _text: &str) {}
}

pub fn parse(source: &str, sink: &mut dyn Sink) {
    let bytes = source.as_bytes();
    let mut cursor = 0;
    let mut text_start = 0;
    while cursor < bytes.len() {
        if bytes[cursor] != b'<' {
            cursor += 1;
            continue;
        }
        if text_start < cursor {
            sink.text(&decode_entities(&source[text_start..cursor]));
        }
        let rest = &source[cursor..];
        if rest.starts_with("<!--") {
            cursor = find(source, cursor + 4, "-->").map(|at| at + 3).unwrap_or(bytes.len());
        } else if rest.starts_with("<![CDATA[") {
            let start = cursor + 9;
            let end = find(source, start, "]]>").unwrap_or(bytes.len());
            sink.text(&source[start..end]);
            cursor = (end + 3).min(bytes.len());
        } else if rest.starts_with("<!") || rest.starts_with("<?") {
            cursor = memchr(source, cursor, b'>').map(|at| at + 1).unwrap_or(bytes.len());
        } else if rest.starts_with("</") {
            let end = memchr(source, cursor, b'>').unwrap_or(bytes.len());
            let name = source[cursor + 2..end].trim().to_ascii_lowercase();
            if !name.is_empty() {
                sink.end(&name);
            }
            cursor = (end + 1).min(bytes.len());
        } else {
            let Some(end) = find_tag_end(source, cursor + 1) else { break };
            let inner = &source[cursor + 1..end];
            let trimmed = inner.trim_end();
            let self_closing = trimmed.ends_with('/');
            let body = if self_closing { trimmed[..trimmed.len() - 1].trim_end() } else { inner };
            let (name, attrs) = parse_tag(body);
            cursor = end + 1;
            if name.is_empty() {
                continue;
            }
            sink.start(&name, &attrs, self_closing);
            if self_closing {
                sink.end(&name);
            } else if matches!(name.as_str(), "script" | "style") {
                let closing = format!("</{name}");
                if let Some(at) = find_ascii_case_insensitive(source, cursor, &closing) {
                    sink.text(&source[cursor..at]);
                    let end = memchr(source, at, b'>').unwrap_or(bytes.len());
                    cursor = (end + 1).min(bytes.len());
                    sink.end(&name);
                }
            }
        }
        text_start = cursor;
    }
    if text_start < bytes.len() {
        sink.text(&decode_entities(&source[text_start..]));
    }
}

fn find(source: &str, from: usize, needle: &str) -> Option<usize> {
    source.get(from..)?.find(needle).map(|offset| from + offset)
}

fn find_ascii_case_insensitive(source: &str, from: usize, needle: &str) -> Option<usize> {
    let haystack = source.as_bytes();
    let needle = needle.as_bytes();
    if needle.len() > haystack.len() {
        return None;
    }
    (from..=haystack.len() - needle.len()).find(|&offset| {
        haystack[offset..offset + needle.len()].eq_ignore_ascii_case(needle)
    })
}

fn memchr(source: &str, from: usize, byte: u8) -> Option<usize> {
    source.as_bytes().get(from..)?.iter().position(|&value| value == byte).map(|offset| from + offset)
}

fn find_tag_end(source: &str, from: usize) -> Option<usize> {
    let bytes = source.as_bytes();
    let mut quote: Option<u8> = None;
    for (offset, &byte) in bytes.iter().enumerate().skip(from) {
        match quote {
            Some(active) if byte == active => quote = None,
            Some(_) => {}
            None if byte == b'"' || byte == b'\'' => quote = Some(byte),
            None if byte == b'>' => return Some(offset),
            None => {}
        }
    }
    None
}

fn parse_tag(body: &str) -> (String, Vec<(String, String)>) {
    let bytes = body.as_bytes();
    let mut index = 0;
    while index < bytes.len() && !bytes[index].is_ascii_whitespace() && bytes[index] != b'/' {
        index += 1;
    }
    let name = body[..index].to_ascii_lowercase();
    let mut attrs = Vec::new();
    while index < bytes.len() {
        while index < bytes.len() && (bytes[index].is_ascii_whitespace() || bytes[index] == b'/') {
            index += 1;
        }
        let name_start = index;
        while index < bytes.len() && !bytes[index].is_ascii_whitespace() && bytes[index] != b'=' && bytes[index] != b'/' {
            index += 1;
        }
        if name_start == index {
            continue;
        }
        let attr_name = body[name_start..index].to_ascii_lowercase();
        while index < bytes.len() && bytes[index].is_ascii_whitespace() {
            index += 1;
        }
        let mut value = String::new();
        if index < bytes.len() && bytes[index] == b'=' {
            index += 1;
            while index < bytes.len() && bytes[index].is_ascii_whitespace() {
                index += 1;
            }
            if index < bytes.len() && (bytes[index] == b'"' || bytes[index] == b'\'') {
                let quote = bytes[index];
                let value_start = index + 1;
                let mut value_end = value_start;
                while value_end < bytes.len() && bytes[value_end] != quote {
                    value_end += 1;
                }
                value = decode_entities(&body[value_start..value_end]);
                index = (value_end + 1).min(bytes.len());
            } else {
                let value_start = index;
                while index < bytes.len() && !bytes[index].is_ascii_whitespace() {
                    index += 1;
                }
                value = decode_entities(&body[value_start..index]);
            }
        }
        attrs.push((attr_name, value));
    }
    (name, attrs)
}

pub fn decode_entities(text: &str) -> String {
    if !text.contains('&') {
        return text.to_string();
    }
    let mut out = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(at) = rest.find('&') {
        out.push_str(&rest[..at]);
        let tail = &rest[at + 1..];
        match tail.find(';') {
            Some(end) if end <= 12 => {
                let entity = &tail[..end];
                match decode_entity(entity) {
                    Some(decoded) => {
                        out.push_str(&decoded);
                        rest = &tail[end + 1..];
                    }
                    None => {
                        out.push('&');
                        rest = tail;
                    }
                }
            }
            _ => {
                out.push('&');
                rest = tail;
            }
        }
    }
    out.push_str(rest);
    out
}

fn decode_entity(entity: &str) -> Option<String> {
    if let Some(number) = entity.strip_prefix('#').and_then(|value| {
        match value.strip_prefix(['x', 'X']) {
            Some(hex) => u32::from_str_radix(hex, 16).ok(),
            None => value.parse::<u32>().ok(),
        }
    }) {
        return char::from_u32(number).map(|ch| ch.to_string());
    }
    let decoded = match entity {
        "amp" => "&",
        "lt" => "<",
        "gt" => ">",
        "quot" => "\"",
        "apos" => "'",
        "nbsp" => "\u{a0}",
        "hellip" => "…",
        "mdash" => "—",
        "ndash" => "–",
        "lsquo" => "‘",
        "rsquo" => "’",
        "ldquo" => "“",
        "rdquo" => "”",
        "laquo" => "«",
        "raquo" => "»",
        "middot" => "·",
        "bull" => "•",
        "times" => "×",
        _ => return None,
    };
    Some(decoded.to_string())
}

#[derive(Debug)]
pub struct Node {
    pub name: String,
    pub attrs: Vec<(String, String)>,
    pub children: Vec<usize>,
    pub text: String,
}

#[derive(Debug)]
pub struct Tree {
    pub nodes: Vec<Node>,
}

struct Builder {
    nodes: Vec<Node>,
    stack: Vec<usize>,
}

impl Sink for Builder {
    fn start(&mut self, name: &str, attrs: &[(String, String)], _self_closing: bool) {
        let id = self.nodes.len();
        self.nodes.push(Node {
            name: name.to_string(),
            attrs: attrs.to_vec(),
            children: Vec::new(),
            text: String::new(),
        });
        let parent = *self.stack.last().expect("root");
        self.nodes[parent].children.push(id);
        self.stack.push(id);
    }

    fn end(&mut self, _name: &str) {
        if self.stack.len() > 1 {
            self.stack.pop();
        }
    }

    fn text(&mut self, text: &str) {
        let id = *self.stack.last().expect("root");
        self.nodes[id].text.push_str(text);
    }
}

pub fn parse_xml(source: &str) -> Tree {
    let mut builder = Builder {
        nodes: vec![Node { name: "#root".into(), attrs: Vec::new(), children: Vec::new(), text: String::new() }],
        stack: vec![0],
    };
    parse(source, &mut builder);
    Tree { nodes: builder.nodes }
}

impl Tree {
    pub fn root(&self) -> usize {
        0
    }

    pub fn attr(&self, id: usize, key: &str) -> Option<&str> {
        self.nodes[id]
            .attrs
            .iter()
            .find(|(name, _)| local_name(name) == key)
            .map(|(_, value)| value.as_str())
    }

    pub fn children_named(&self, id: usize, name: &str) -> Vec<usize> {
        self.nodes[id]
            .children
            .iter()
            .copied()
            .filter(|&child| local_name(&self.nodes[child].name) == name)
            .collect()
    }

    pub fn find(&self, id: usize, name: &str) -> Option<usize> {
        if local_name(&self.nodes[id].name) == name {
            return Some(id);
        }
        self.nodes[id].children.iter().find_map(|&child| self.find(child, name))
    }

    pub fn find_all(&self, id: usize, name: &str) -> Vec<usize> {
        let mut found = Vec::new();
        self.collect(id, name, &mut found);
        found
    }

    fn collect(&self, id: usize, name: &str, found: &mut Vec<usize>) {
        if local_name(&self.nodes[id].name) == name {
            found.push(id);
        }
        for &child in &self.nodes[id].children {
            self.collect(child, name, found);
        }
    }

    pub fn text_of(&self, id: usize) -> String {
        let mut text = self.nodes[id].text.clone();
        for &child in &self.nodes[id].children {
            text.push_str(&self.text_of(child));
        }
        text
    }
}

fn local_name(name: &str) -> &str {
    name.rsplit(':').next().unwrap_or(name)
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Recorder {
        events: Vec<String>,
    }

    impl Sink for Recorder {
        fn start(&mut self, name: &str, attrs: &[(String, String)], self_closing: bool) {
            self.events.push(format!("start:{name}:{}:{self_closing}", attrs.len()));
        }

        fn end(&mut self, name: &str) {
            self.events.push(format!("end:{name}"));
        }

        fn text(&mut self, text: &str) {
            self.events.push(format!("text:{text}"));
        }
    }

    #[test]
    fn emits_entities_void_tags_and_raw_text() {
        let mut recorder = Recorder { events: Vec::new() };
        parse("<p>A &amp; B<br/>C &#72;</p><script>x<y</script>", &mut recorder);
        assert_eq!(
            recorder.events,
            vec![
                "start:p:0:false",
                "text:A & B",
                "start:br:0:true",
                "end:br",
                "text:C H",
                "end:p",
                "start:script:0:false",
                "text:x<y",
                "end:script",
            ]
        );
    }

    #[test]
    fn builds_nested_tree_from_namespaced_xml() {
        let tree = parse_xml("<?xml version='1.0'?><opf:package><opf:manifest><item id='a' href='a.xhtml'/></opf:manifest></opf:package>");
        let item = tree.find(tree.root(), "item").expect("item");
        assert_eq!(tree.attr(item, "href"), Some("a.xhtml"));
    }
}
