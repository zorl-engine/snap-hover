# Opens three ordinary, resizable windows for the tests.
import gi
gi.require_version('Gtk', '4.0')
from gi.repository import Gtk

app = Gtk.Application(application_id='cloud.zorl.snaphover.test')

def on_activate(a):
    for name in ('Alpha', 'Beta', 'Gamma'):
        w = Gtk.ApplicationWindow(application=a, title=name)
        w.set_default_size(700, 500)
        w.set_child(Gtk.Label(label=name))
        w.present()

app.connect('activate', on_activate)
app.run([])
