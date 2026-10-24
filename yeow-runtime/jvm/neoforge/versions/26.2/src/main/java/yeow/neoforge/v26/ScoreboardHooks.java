package yeow.neoforge.v26;

import net.minecraft.world.scores.PlayerTeam;
import net.minecraft.world.scores.TeamColor;

import java.util.Locale;
import java.util.Optional;

/**
 * 26.2 / 26.3 的队伍颜色分叉：`PlayerTeam#setColor(Optional<TeamColor>)`。
 * 枚举名与 ChatFormatting 一致（BLACK / DARK_BLUE / …）；26.1 用 ChatFormatting（见其版本目录）。
 */
final class ScoreboardHooks {
    private ScoreboardHooks() {}

    static void setTeamColor(PlayerTeam team, String color) {
        team.setColor(Optional.of(TeamColor.valueOf(String.valueOf(color).toUpperCase(Locale.ROOT))));
    }

    static String teamColor(PlayerTeam team) {
        return team.getColor().map(Enum::name).orElse(null);
    }
}
