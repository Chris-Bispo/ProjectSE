# SE RPG - Redesign Plan

## Design System (from design-taste-frontend + ui-ux-pro-max)

**Kind:** Gaming (software, site-kind: gaming)
**Product:** Tabletop RPG character sheet & campaign manager
**Primary Action:** "Create Character" / "Join Campaign"

### Color Palette (Gaming Dark Mode - Neon Purple + Rose)
```
Primary:           #7C3AED    (--color-primary)
On Primary:        #FFFFFF    (--color-on-primary)
Secondary:         #A78BFA    (--color-secondary)
On Secondary:      #0F172A    (--color-on-secondary)
Accent/CTA:        #F43F5E    (--color-accent)  /* Rose for dice rolls, critical hits */
On Accent/CTA:     #000000    (--color-on-accent)
Background:        #0A0A15    (--color-background)  /* Deeper than default */
Foreground:        #E2E8F0    (--color-foreground)
Card:              #141225    (--color-card)
Card Foreground:   #E2E8F0    (--color-card-foreground)
Muted:             #1E1C30    (--color-muted)
Muted Foreground:  #94A3B8    (--color-muted-foreground)
Border:            #4C1D95    (--color-border)
Destructive:       #EF4444    (--color-destructive)
On Destructive:    #000000    (--color-on-destructive)
Ring:              #7C3AED    (--color-ring)
Success:           #22C55E    (--color-success)  /* For critical success */
Warning:           #F59E0B    (--color-warning)  /* For partial success */
```

### Typography
- **Display/Headings:** Russo One (gaming, bold, esports feel)
- **UI/Body:** Chakra Petch (technical, monospace-adjacent, good for numbers)
- **CSS Import:** `@import url('https://fonts.googleapis.com/css2?family=Chakra+Petch:wght@300;400;500;600;700&family=Russo+One&display=swap');`

### Style: 3D & Hyperrealism (Gaming)
- Depth, realistic textures, spatial navigation
- Neon glows, subtle particle effects
- Dark immersive backgrounds

### Layout Structure (Gaming Plan)

#### Pages:
1. **Auth (Login/Register)** - Hero entrance, branded
2. **Home (Campaigns List)** - "My Tables" dashboard
3. **Campaign View** - Table overview with characters/NPCs
4. **Character Sheet** - The main "app-frame" equivalent

#### Character Sheet Sections (One per screen):
1. **Header/Identity** - Name, mode switcher, key stats at glance
2. **Attributes Grid** - 6 attributes with mod/dados calculations live
3. **Resources** - HP, Mana, Stamina bars with visual feedback
4. **Actions/Abilities** - Cards with dice roll animations
5. **Skills** - Grid with inline roll buttons
6. **Notes** - Freeform

### Motion Design (from motion-design + gsap)
- **Hero Entrance:** Staggered fade + slide up (250-350ms, power1.out)
- **Button Hover:** y: -2px, scale: 1.02, glow (150-200ms, power1.out)
- **Button Press:** scale: 0.98 (50ms)
- **Card Hover:** lift 2px, border glow (200ms, power2.out)
- **Dice Roll:** Shake + particle burst + number count-up (600-800ms)
- **Critical Hit:** Screen flash + particle explosion + sound
- **Mode Switch:** Cross-fade + content morph (300ms)
- **Auto-save indicator:** Pulse animation
- **Respects:** `prefers-reduced-motion`

### Key Interactions
- **Dice Roller:** Visual dice animation, shows individual dice, highlights max/advantage
- **Attribute/Skill Inline Edit:** Immediate calculation updates
- **Resource Bars:** Draggable, visual feedback on change
- **Ability Cards:** Click to roll, shows hit/damage breakdown
- **Free Roll Input:** Enter to roll, history log
- **Campaign Cards:** Hover lift, click to enter

### Responsive Breakpoints
- **1440px:** Full grid, side-by-side panels
- **1024px:** Stacked panels, preserved layouts
- **768px:** Single column, touch-optimized (44px targets)
- **390px:** Mobile-first, bottom action bar

### Accessibility
- Contrast 4.5:1 minimum (WCAG AA)
- Visible focus rings (--color-ring)
- Keyboard navigation throughout
- ARIA labels on icon buttons
- `prefers-reduced-motion` respected
- Semantic heading hierarchy

### Components to Build/Redesign
1. **Button System** - solid, pill, tonal, ghost variants
2. **Card System** - base, hover-lift, interactive
3. **Input System** - numbered, dice-aware
4. **Dice Roller Widget** - animated, accessible
5. **Resource Bar** - visual, draggable
6. **Stat Block** - attribute + mod + dados
7. **Ability Card** - cost, roll, result display
8. **Toast/Notification** - animated, dismissible
9. **Modal/Dialog** - for confirmations
10. **Navigation** - campaign breadcrumb, user menu
11. **Loading States** - skeleton, dice shimmer

### Technical Stack
- Vanilla ES Modules (no framework)
- CSS Custom Properties for theming
- GSAP for animations (via CDN)
- IntersectionObserver for scroll-triggered animations
- LocalStorage for preferences (theme, reduced motion)