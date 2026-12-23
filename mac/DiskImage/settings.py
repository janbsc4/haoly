# The window that opens with Haoly.dmg, for dmgbuild (see mac/disk_image.sh). The icons sit
# on the card drawn in src/assets/haoly-disk-image.svg, so move both together.
# "defines" comes from dmgbuild's -D options.
root = defines["root"]  # noqa: F821

format = "UDZO"
icon = f"{root}/mac/build/Haoly.app/Contents/Resources/Haoly.icns"
background = f"{root}/mac/DiskImage/background.png"

files = [f"{root}/mac/build/Haoly.app"]
symlinks = {"Applications": "/Applications"}

window_rect = ((240, 240), (660, 432))
default_view = "icon-view"
icon_size = 128
text_size = 13
icon_locations = {"Haoly.app": (190, 222), "Applications": (470, 222)}
