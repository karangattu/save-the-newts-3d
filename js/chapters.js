// The poster and the rescue counter use the same targets.
const chapters = [
    { title: 'Clear Night', goal: 3, icon: 'moon', hint: 'Sweep the beam across the yellow lines.' },
    { title: 'Twilight Road', goal: 5, icon: 'cloud-sun', hint: 'Listen for cars around the bend.' },
    { title: 'Storm Road', goal: 8, icon: 'cloud-showers-heavy', hint: 'Watch for headlights through the rain.' }
];

export function getChapter(level) {
    if (level <= chapters.length) return chapters[level - 1];
    const wave = level - chapters.length;
    return {
        title: 'Endless Mode', wave, goal: chapters.at(-1).goal + wave * 3,
        icon: 'infinity', hint: 'Traffic gets heavier with every wave.'
    };
}
