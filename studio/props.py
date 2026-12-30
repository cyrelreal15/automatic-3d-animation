"""Things people can hold and use. Each prop is data: shapes, size, how a hand takes it, how it rests.

grip: side   - wrap the fingers round an upright cylinder (mug, bottle)
      stick  - a handle across the palm (hammer, torch, umbrella)
      pinch  - between thumb and fingertips (pen, key)
      flat   - lies in the hand, face towards the holder (phone, letter)
      two    - both hands, one each side (box, tray)
Origin is the resting point underneath the prop; up is +Z."""

P = {}


def prop(name, grip, r, at, rest, shapes, mouth=None, mass=.3, half=None, tip=None):
    """r: radius under the fingers. at: height of the grip. rest: (half width, half depth, height)."""
    P[name] = dict(grip=grip, r=r, at=at, box=rest, shapes=shapes, mouth=mouth, mass=mass, half=half, tip=tip)


def cyl(c, r, h, m, r2=None, axis='z'):
    return dict(k='cyl', c=c, r=r, r2=r if r2 is None else r2, h=h, m=m, axis=axis)


def box(c, s, m, bev=.004):
    return dict(k='box', c=c, s=s, m=m, bev=bev)


def ball(c, r, m, s=(1, 1, 1)):
    return dict(k='ball', c=c, r=r, m=m, s=s)


prop('mug', 'side', .038, .05, (.04, .04, .1), [cyl((0, 0, .05), .038, .1, 'ceramic', .04), cyl((0, 0, .098), .034, .006, 'coffee'),
     dict(k='ring', c=(.052, 0, .05), r=.025, t=.007, m='ceramic', axis='y')], mouth=.1)
prop('glass', 'side', .032, .05, (.034, .034, .12), [cyl((0, 0, .06), .030, .12, 'glass', .035), cyl((0, 0, .04), .027, .07, 'juice', .03)], mouth=.12)
prop('bottle', 'side', .034, .08, (.036, .036, .24), [cyl((0, 0, .08), .034, .16, 'water'), cyl((0, 0, .185), .034, .05, 'water', .014),
     cyl((0, 0, .225), .015, .03, 'blue')], mouth=.24)
prop('sandwich', 'side', .03, .035, (.05, .03, .06), [box((0, 0, .015), (.1, .06, .03), 'bread', .01), box((0, 0, .033), (.108, .066, .008), 'green', .002),
     box((0, 0, .05), (.1, .06, .03), 'bread', .01)], mouth=.045)
prop('apple', 'side', .04, .04, (.04, .04, .085), [ball((0, 0, .04), .04, 'red', (1, 1, .95)), cyl((0, 0, .083), .003, .02, 'wood')], mouth=.06)
prop('hammer', 'stick', .015, .07, (.06, .02, .3), [cyl((0, 0, .13), .014, .26, 'wood'), cyl((0, 0, .27), .022, .11, 'metal', axis='x')], mass=.7, tip=(.055, 0, .27))
prop('flashlight', 'stick', .019, .07, (.03, .03, .2), [cyl((0, 0, .075), .018, .15, 'black'), cyl((0, 0, .17), .018, .04, 'black', .03), cyl((0, 0, .191), .027, .004, 'lamp')])
prop('sword', 'stick', .015, .07, (.09, .02, .95), [cyl((0, 0, .08), .014, .16, 'leather'), box((0, 0, .165), (.17, .03, .02), 'gold'),
     box((0, 0, .55), (.045, .008, .76), 'metal', .003)], mass=1.2)
prop('umbrella', 'stick', .014, .08, (.45, .45, .9), [cyl((0, 0, .42), .009, .84, 'metal'), cyl((0, 0, .06), .015, .12, 'wood'),
     cyl((0, 0, .8), .5, .16, 'red', .01)])
prop('book', 'flat', .012, .11, (.08, .012, .22), [box((0, 0, .11), (.15, .024, .22), 'cover'), box((.004, 0, .11), (.145, .018, .21), 'paper', .001)])
prop('phone', 'flat', .006, .07, (.037, .006, .15), [box((0, 0, .075), (.074, .01, .15), 'black', .006), box((0, -.0056, .075), (.066, .001, .138), 'screen', 0)])
prop('letter', 'flat', .003, .06, (.075, .003, .11), [box((0, 0, .055), (.15, .003, .105), 'paper', .001), box((0, -.002, .055), (.02, .002, .02), 'red', .001)])
prop('pen', 'pinch', .005, .045, (.006, .006, .14), [cyl((0, 0, .08), .005, .12, 'blue'), cyl((0, 0, .01), .001, .02, 'metal', .005)], mass=.02, tip=(0, 0, 0))
prop('key', 'pinch', .006, .07, (.012, .004, .09), [cyl((0, 0, .035), .003, .07, 'gold'), dict(k='ring', c=(0, 0, .078), r=.013, t=.004, m='gold', axis='y'),
     box((.006, 0, .01), (.012, .003, .014), 'gold', .001)], mass=.02)
prop('ball', 'side', .055, .055, (.055, .055, .11), [ball((0, 0, .055), .055, 'orange')], mass=.15)
prop('box', 'two', .15, .12, (.17, .13, .24), [box((0, 0, .12), (.34, .26, .24), 'cardboard', .006), box((0, 0, .2405), (.05, .262, .002), 'tape', 0)], mass=3., half=.17)
prop('gift', 'two', .13, .1, (.13, .13, .22), [box((0, 0, .1), (.26, .26, .2), 'purple', .006), box((0, 0, .1), (.264, .04, .204), 'gold', .002),
     box((0, 0, .1), (.04, .264, .204), 'gold', .002), ball((0, 0, .215), .03, 'gold', (1.6, .7, .6))], mass=1., half=.13)
prop('laptop', 'two', .16, .02, (.17, .12, .24), [box((0, 0, .009), (.34, .24, .018), 'metal', .004), box((0, .128, .125), (.34, .012, .22), 'metal', .004),
     box((0, .1212, .125), (.31, .002, .19), 'screen', 0), box((0, -.01, .0185), (.28, .1, .002), 'black', 0)], mass=1.4, half=.17)
prop('plate', 'two', .11, .015, (.12, .12, .03), [cyl((0, 0, .008), .07, .014, 'ceramic', .12), ball((0, 0, .02), .06, 'food', (1, 1, .5))], half=.12)
