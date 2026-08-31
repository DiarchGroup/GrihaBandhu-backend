import { Reflector } from '@nestjs/core';
import { PERMISSIONS } from '../../common/constants/permissions';
import { PROJECT_PERMISSIONS_KEY } from '../../common/decorators/project-permissions.decorator';
import { AiPlannerController } from './ai-planner.controller';

describe('AiPlannerController', () => {
  it('requires project view access for every planner route', () => {
    expect(
      new Reflector().get<string[]>(
        PROJECT_PERMISSIONS_KEY,
        AiPlannerController,
      ),
    ).toEqual([PERMISSIONS.PROJECT_VIEW]);
  });
});
