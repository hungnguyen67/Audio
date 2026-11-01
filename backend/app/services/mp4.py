def _iter_boxes(data, start, end):
    offset = start
    while offset + 8 <= end:
        size = int.from_bytes(data[offset:offset + 4], "big")
        box_type = data[offset + 4:offset + 8]
        header_size = 8
        if size == 1:
            if offset + 16 > end:
                return
            size = int.from_bytes(data[offset + 8:offset + 16], "big")
            header_size = 16
        elif size == 0:
            size = end - offset

        if size < header_size or offset + size > end:
            return

        yield box_type, offset + header_size, offset + size
        offset += size


def has_video_track(data):
    for box_type, box_start, box_end in _iter_boxes(data, 0, len(data)):
        if box_type != b"moov":
            continue
        for track_type, track_start, track_end in _iter_boxes(data, box_start, box_end):
            if track_type != b"trak":
                continue
            for media_type, media_start, media_end in _iter_boxes(data, track_start, track_end):
                if media_type != b"mdia":
                    continue
                for handler_type, handler_start, handler_end in _iter_boxes(data, media_start, media_end):
                    if (
                        handler_type == b"hdlr"
                        and handler_start + 12 <= handler_end
                        and data[handler_start + 8:handler_start + 12] == b"vide"
                    ):
                        return True
    return False
