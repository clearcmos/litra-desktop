pkgname=litra-plasmoid
pkgdesc='KDE Plasma 6 plasmoid for Logitech Litra lights'
pkgver=1.0.0
pkgrel=1
arch=('any')
url='https://github.com/clearcmos/litra-desktop'
license=('MIT')
# The widget shells out to the `litra` CLI and links nothing, so the stock
# upstream package is all it needs. This used to build a forked CLI from
# source; it no longer builds any Rust at all.
depends=('litra' 'plasma-workspace')
source=("$pkgname::git+https://github.com/clearcmos/litra-desktop.git")
sha256sums=('SKIP')

pkgver() {
    cd "$pkgname"
    printf "1.0.0.r%s.%s" "$(git rev-list --count HEAD)" "$(git rev-parse --short HEAD)"
}

package() {
    cd "$pkgname"

    # The plugin id is load-bearing: Plasma stores it in the panel's applet
    # config, so changing it makes the widget vanish from an existing panel
    # rather than upgrade in place.
    local plasmoid_dir="$pkgdir/usr/share/plasma/plasmoids/io.github.clearcmos.litra"

    # Copy the package tree wholesale rather than naming each file. A per-file
    # list silently dropped a JS module that main.qml imports, which installs a
    # widget that will not load at all.
    install -d "$plasmoid_dir"
    cp -r tray-plasmoid/package/. "$plasmoid_dir/"
    find "$plasmoid_dir" -type d -exec chmod 755 {} +
    find "$plasmoid_dir" -type f -exec chmod 644 {} +

    install -Dm644 LICENSE "$pkgdir/usr/share/licenses/$pkgname/LICENSE"
}
